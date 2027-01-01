import { livePayrollEnabled } from './payroll-pilot.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireThat } from './model.js';

export type Instruction = {
  gateway: string;
  vault?: string;
  number: string;
  bank: string;
  holder: string;
  minor: number;
  reference: string;
};
export type Result = 'cleared' | 'rejected' | 'checking' | 'attention';
const config = z.object({
  endpoint: z.string().optional(),
  secret: z.string().min(12),
  apiKey: z.string().optional(),
  source: z.string().optional(),
  limitMinor: z.number().int().positive().safe(),
  live: z.boolean(),
});
export function credentials(property: string, gateway: string, vault = 'primary') {
  const value: unknown = JSON.parse(process.env.LADYLYNX_PAYOUTS ?? '{}');
  const all = z.record(z.string(), z.record(z.string(), config)).parse(value);
  requireThat(/^[a-zA-Z0-9_-]{1,40}$/.test(vault), 'Unknown credential profile');
  const c = all[property]?.[vault === 'primary' ? gateway : gateway + '@' + vault];
  requireThat(
    gateway !== 'CoralPay' ||
      (c?.source &&
        c.apiKey &&
        /^https:\/\/[a-z0-9.-]+\.coralpay\.com(:[0-9]+)?\/FastChannel\/api$/.test(
          c.endpoint ?? '',
        ) &&
        !c.endpoint?.includes('testdev.')),
    'CoralPay merchant host required',
  );
  requireThat(
    c?.live &&
      ['Paystack', 'Monnify', 'Flutterwave', 'CoralPay'].includes(gateway) &&
      (gateway !== 'Monnify' || (c.apiKey && /^\d{10}$/.test(c.source ?? ''))),
    'No active payout credentials for this hotel and provider',
  );
  return c;
}
const sameName = (a: unknown, b: string) =>
  typeof a === 'string' &&
  a.trim().replace(/\s+/g, ' ').toUpperCase() === b.trim().replace(/\s+/g, ' ').toUpperCase();
const obj = z.record(z.string(), z.unknown());
function confirmed(value: unknown, i: Instruction): Result {
  const d = obj.parse(value);
  if (d.reference !== i.reference || d.currency !== 'NGN') return 'attention';
  const ps = i.gateway === 'Paystack',
    mn = i.gateway === 'Monnify';
  const a = ps ? obj.parse(obj.parse(d.recipient).details) : d;
  if (
    (mn ? a.destinationAccountNumber : a.account_number) !== i.number ||
    (mn ? a.destinationBankCode : a.bank_code) !== i.bank
  )
    return 'attention';
  if (
    !/^\d+(\.\d{1,2})?$/.test(String(d.amount)) ||
    Math.round(Number(d.amount) * (ps ? 1 : 100)) !== i.minor
  )
    return 'attention';
  const status = String(d.status).toUpperCase();
  if ((mn ? ['SUCCESS', 'COMPLETED'] : ps ? ['SUCCESS'] : ['SUCCESSFUL']).includes(status))
    return 'cleared';
  if (['FAILED', 'REVERSED'].includes(status)) return 'rejected';
  return ['PENDING', 'PROCESSING', 'NEW'].includes(status) ? 'checking' : 'attention';
}
// A lost initiation response permits only a lookup, never another POST.
export async function transact(
  property: string,
  i: Instruction,
  initiate: boolean,
  request = fetch,
): Promise<Result> {
  requireThat(!initiate || livePayrollEnabled(), 'Live salary payments are disabled');
  const c = credentials(property, i.gateway, i.vault);
  requireThat(
    /^[0-9]{10}$/.test(i.number) &&
      /^\d{3,12}$/.test(i.bank) &&
      /^[a-z0-9-]{16,48}$/.test(i.reference) &&
      Number.isSafeInteger(i.minor) &&
      i.minor > 0 &&
      (!initiate || i.minor <= c.limitMinor),
    'Invalid instruction',
  );
  const ps = i.gateway === 'Paystack',
    mn = i.gateway === 'Monnify';
  if (i.gateway === 'CoralPay') return fastChannel(c, i, initiate, request);
  const origin = ps
    ? 'https://api.paystack.co'
    : mn
      ? 'https://api.monnify.com'
      : 'https://api.flutterwave.com/v3';
  let auth = mn
    ? 'Basic ' + Buffer.from(c.apiKey + ':' + c.secret).toString('base64')
    : 'Bearer ' + c.secret;
  async function call(path: string, body?: object) {
    const r = await request(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(7500),
    });
    if (!r.ok) throw Error('Provider unavailable');
    const result = obj.parse(await r.json());
    if (
      mn
        ? result.requestSuccessful !== true
        : ps
          ? result.status !== true
          : result.status !== 'success'
    )
      throw Error('Unconfirmed response');
    return mn ? result.responseBody : result.data;
  }
  const { number, bank, reference, holder, minor } = i,
    amount = minor / 100;
  if (mn) {
    const token = obj.parse(await call('/api/v1/auth/login', {}));
    auth = 'Bearer ' + z.string().min(1).parse(token.accessToken);
  }
  if (!initiate) {
    if (ps) return confirmed(await call('/transfer/verify/' + reference), i);
    if (mn)
      return confirmed(
        await call('/api/v2/disbursements/single/summary?reference=' + reference),
        i,
      );
    const list = z
      .array(obj)
      .parse(await call('/transfers?reference=' + reference))
      .filter((d) => d.reference === reference);
    if (list.length !== 1 || !/^\d+$/.test(String(list[0].id))) return 'attention';
    return confirmed(await call('/transfers/' + list[0].id), i);
  }
  const beneficiary = obj.parse(
    ps
      ? await call('/bank/resolve?account_number=' + number + '&bank_code=' + bank)
      : mn
        ? await call(
            '/api/v2/disbursements/account/validate?accountNumber=' + number + '&bankCode=' + bank,
          )
        : await call('/accounts/resolve', { account_number: number, account_bank: bank }),
  );
  if (
    (mn ? beneficiary.accountNumber : beneficiary.account_number) !== number ||
    !sameName(mn ? beneficiary.accountName : beneficiary.account_name, holder)
  )
    return 'rejected';
  const narration = 'Salary ' + reference;
  if (ps) {
    const recipient = obj.parse(
      await call('/transferrecipient', {
        type: 'nuban',
        name: holder,
        account_number: number,
        bank_code: bank,
        currency: 'NGN',
      }),
    );
    const details = obj.parse(recipient.details);
    if (
      !recipient.active ||
      details.account_number !== number ||
      details.bank_code !== bank ||
      !z
        .string()
        .regex(/^RCP_[A-Za-z0-9]+$/)
        .safeParse(recipient.recipient_code).success
    )
      return 'rejected';
    await call('/transfer', {
      source: 'balance',
      reason: narration,
      amount: minor,
      reference,
      currency: 'NGN',
      recipient: recipient.recipient_code,
    });
  } else if (mn) {
    await call('/api/v2/disbursements/single', {
      amount,
      reference,
      narration,
      destinationBankCode: bank,
      destinationAccountNumber: number,
      destinationAccountName: holder,
      currency: 'NGN',
      sourceAccountNumber: c.source,
    });
  } else {
    await call('/transfers', {
      account_bank: bank,
      account_number: number,
      amount,
      reference,
      narration,
      currency: 'NGN',
      debit_currency: 'NGN',
    });
  }
  return 'checking';
}

const sessions = new Map<string, { token: string; key: string; until: number }>();
async function fastChannel(
  c: z.infer<typeof config>,
  i: Instruction,
  initiate: boolean,
  request: typeof fetch,
): Promise<Result> {
  const identity = createHash('sha256').update(JSON.stringify(c)).digest('hex');
  async function post(path: string, data: object, token?: string) {
    const r = await request(c.endpoint + '/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(data),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      sessions.delete(identity);
      throw Error('Fast Channel unavailable');
    }
    const d = obj.parse(await r.json()),
      h = obj.parse(d.responseHeader);
    if (h.responseCode !== '00') {
      sessions.delete(identity);
      throw Error('Check Fast Channel status');
    }
    return d;
  }
  let s = sessions.get(identity);
  if (!s || !(s.until > Date.now() + 30000)) {
    const a = await post('Authentication', { username: c.apiKey, password: c.secret });
    s = {
      token: z.string().min(1).parse(a.token),
      key: z.string().min(1).parse(a.key),
      until: Date.parse(String(a.expiryDate)),
    };
    sessions.set(identity, s);
  }
  const session = s;
  function signed(traceId: string) {
    const timeStamp = Math.floor(Date.now() / 1000);
    return {
      traceId,
      timeStamp,
      signature: createHash('sha512')
        .update(String(c.source) + traceId + timeStamp + session.key)
        .digest('hex'),
    };
  }
  if (initiate) {
    const q = signed(randomUUID().replaceAll('-', ''));
    const a = await post(
      'NameEnquiry',
      { ...q, enquiryDetails: { accountNumber: i.number, bankCode: i.bank } },
      s.token,
    );
    if (
      a.traceId !== q.traceId ||
      a.accountNumber !== i.number ||
      a.bankCode !== i.bank ||
      !sameName(a.accountName, i.holder)
    )
      return 'rejected';
    const { traceId, signature, timeStamp } = signed(i.reference);
    await post(
      'SinglePost',
      {
        traceId,
        signature,
        timestamp: timeStamp,
        transactionDetails: {
          creditAccount: i.number,
          creditAccountName: i.holder,
          creditBankCode: i.bank,
          narration: 'Salary ' + traceId,
          amount: i.minor / 100,
        },
      },
      s.token,
    );
    return 'checking';
  }
  const d = await post('TransactionQuery', signed(i.reference), s.token);
  const h = obj.parse(d.responseHeader),
    list = z.array(obj).parse(d.transactionList),
    a = list[0];
  if (
    h.traceId !== i.reference ||
    h.merchantId !== c.source ||
    list.length !== 1 ||
    a.creditAccount !== i.number ||
    a.creditBankCode !== i.bank ||
    !sameName(a.creditAccountName, i.holder) ||
    Number(a.amount) !== i.minor / 100 ||
    Number(h.transactionAmount) !== i.minor / 100
  )
    return 'attention';
  return a.responseCode === '00'
    ? 'cleared'
    : a.responseCode === '09'
      ? 'checking'
      : a.responseCode === '01'
        ? 'rejected'
        : 'attention';
}

export async function balance(p: string, g: string, key: string, request = fetch) {
  const c = credentials(p, g, key);
  requireThat(
    g !== 'CoralPay',
    'Fast Channel does not specify a wallet endpoint. Use verified merchant evidence.',
  );
  async function query(url: string, auth: string, login = false) {
    const r = await request(url, {
      method: login ? 'POST' : 'GET',
      redirect: 'error',
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(1600),
    });
    requireThat(r.ok, 'Wallet unavailable');
    return obj.parse(await r.json());
  }
  let v: unknown;
  if (g === 'Monnify') {
    const a = await query(
      'https://api.monnify.com/api/v1/auth/login',
      'Basic ' + Buffer.from(c.apiKey + ':' + c.secret).toString('base64'),
      true,
    );
    const b = await query(
      'https://api.monnify.com/api/v2/disbursements/wallet-balance?accountNumber=' + c.source,
      'Bearer ' + z.string().min(1).parse(obj.parse(a.responseBody).accessToken),
    );
    const d = obj.parse(b.responseBody);
    requireThat(b.requestSuccessful === true && d.accountNumber === c.source, 'Unconfirmed wallet');
    v = d.availableBalance;
  } else if (g === 'Paystack') {
    const b = await query('https://api.paystack.co/balance', 'Bearer ' + c.secret);
    requireThat(b.status === true, 'Unconfirmed wallet');
    v =
      Number(
        z
          .array(obj)
          .parse(b.data)
          .find((x) => x.currency === 'NGN')?.balance,
      ) / 100;
  } else {
    const b = await query('https://api.flutterwave.com/v3/balances/NGN', 'Bearer ' + c.secret);
    const d = obj.parse(b.data);
    requireThat(b.status === 'success' && d.currency === 'NGN', 'Unconfirmed wallet');
    v = d.available_balance;
  }
  const minor = Math.round(Number(v) * 100);
  requireThat(
    typeof v === 'number' && Number.isSafeInteger(minor) && minor >= 0,
    'Unconfirmed balance',
  );
  return minor;
}
