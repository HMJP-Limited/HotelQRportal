import { setTimeout } from 'node:timers';
import { URL } from 'node:url';
const uuid = (n, p = '3') => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export function menuFixture(base) {
  let options = {},
    language = 'en',
    currency = 'NGN',
    requests = [],
    cartItems = [];
  const categories = [
    ['Mains', 'Comforting favourites, made for your stay.'],
    ['Drinks', 'Something refreshing.'],
    ['Desserts', 'A sweet finish.'],
  ].map(([name, description], i) => ({
    id: uuid(i + 1, '2'),
    parentId: null,
    code: name.toLowerCase(),
    name,
    description,
    sortOrder: i,
  }));
  const modifiers = [
    {
      id: uuid(1, '5'),
      name: 'Choose your style',
      type: 'single',
      min: 1,
      max: 1,
      options: [
        { id: uuid(1, '6'), name: 'Classic', priceDeltaMinor: '0', allergenTags: [] },
        { id: uuid(2, '6'), name: 'With chicken', priceDeltaMinor: '50000', allergenTags: [] },
      ],
    },
  ];
  const extraModifiers = [
    {
      id: uuid(2, '5'),
      name: 'Add something extra',
      type: 'multiple',
      min: 0,
      max: 2,
      options: [
        {
          id: uuid(3, '6'),
          name: 'Creamy sauce',
          priceDeltaMinor: '25000',
          allergenTags: ['milk'],
        },
        {
          id: uuid(4, '6'),
          name: 'Crunchy topping',
          priceDeltaMinor: '15000',
          allergenTags: ['tree_nuts'],
        },
        { id: uuid(5, '6'), name: 'Extra vegetables', priceDeltaMinor: '10000', allergenTags: [] },
      ],
    },
    {
      id: uuid(3, '5'),
      name: 'Preferred finish',
      type: 'single',
      min: 0,
      max: 1,
      options: [{ id: uuid(6, '6'), name: 'Fresh herbs', priceDeltaMinor: '0', allergenTags: [] }],
    },
  ];
  const groupsFor = (item) =>
    item.id === uuid(1) && options.complex
      ? [...modifiers, ...extraModifiers]
      : item.modifierGroups;
  function line(item, body, index) {
    const groups = groupsFor(item),
      delta = (body.selectedModifiers ?? []).reduce(
        (sum, selection) =>
          sum +
          Number(
            groups
              .find((group) => group.id === selection.groupId)
              ?.options.find((option) => option.id === selection.optionId)?.priceDeltaMinor ?? 0,
          ) *
            selection.qty,
        0,
      );
    const price = Number(item.priceMinor) + delta;
    return {
      ...body,
      id: uuid(index + 1, '7'),
      name: item.name,
      imageUrl: item.imageUrl,
      unitPriceMinor: String(price),
      linePriceMinor: String(price * body.quantity),
      allergenConflictWarnings: body.allergenConflictWarnings ?? [],
      allergenAcknowledgements: body.allergenAcknowledgements ?? [],
      ...(options.legacyCart
        ? {}
        : {
            modifierGroups: options.missingGroups ? [] : groups,
            allergenTags: item.allergenTags,
            allergenDisclosure: item.allergenDisclosure,
          }),
    };
  }
  const raw = [
    [
      'Smoky jollof rice',
      'Long-grain rice, slow-cooked tomato and warm spices.',
      200000,
      0,
      ['peanuts'],
      ['vegan'],
      true,
    ],
    [
      'Grilled catch with seasonal vegetables',
      'Freshly grilled fish with a colourful side and citrus dressing.',
      450000,
      0,
      ['fish'],
      ['gluten_free'],
      true,
    ],
    [
      'Garden bowl',
      'Crisp vegetables, grains and a bright house dressing.',
      180000,
      0,
      [],
      ['vegan', 'gluten_free'],
      true,
    ],
    ['Citrus cooler', 'Fresh citrus and a sparkling finish.', 80000, 1, [], ['vegan'], true],
    [
      'Barista coffee',
      'Freshly brewed, served your way.',
      65000,
      1,
      ['milk'],
      ['vegetarian'],
      true,
    ],
    [
      'Chocolate dessert with a very long descriptive name',
      'Rich chocolate and a delicate crumb, prepared in our kitchen.',
      150000,
      2,
      ['eggs', 'milk'],
      ['vegetarian'],
      false,
    ],
    [
      'Seasonal fruit plate',
      'A selection of fresh seasonal fruit.',
      120000,
      2,
      [],
      ['vegan'],
      true,
    ],
    [
      'Daily chef’s special',
      'Ask the team about today’s preparation.',
      250000,
      -1,
      ['gluten'],
      [],
      true,
    ],
  ];
  function context() {
    return {
      ...base,
      allergensEnabled: options.allergensEnabled !== false,
      locale: options.rtl ? 'ar' : (options.locale ?? base.locale),
      location: options.location ?? { type: 'table', label: '12' },
      checkoutMethods: options.checkoutMethods,
      transferAccount: options.transferAccount,
      posCollection: options.posCollection,
      outletName: 'Restaurant',
      displayCurrency: currency,
      displayCurrencies: ['NGN', 'USD'],
      displayRate: currency === 'USD' ? '0.0005' : '1',
      displayRateUpdatedAt: currency === 'USD' ? '2026-11-15T10:00:00Z' : null,
      reservationHandoffAvailable: true,
      presentation: {
        design: 'express',
        colourMode: 'hotel',
        showSearch: true,
        showServices: true,
        showReservationLink: true,
        stickyBasket: true,
        ...options.presentation,
      },
    };
  }
  function items(lang = 'en') {
    return raw.map(([name, description, price, category, allergens, dietary, available], i) => ({
      id: uuid(i + 1),
      menuItemId: uuid(i + 1, '4'),
      name:
        lang === 'ar'
          ? [
              'أرز جولوف المدخن',
              'سمك مشوي مع الخضروات',
              'سلطة الحديقة',
              'مشروب الحمضيات',
              'قهوة طازجة',
              'حلوى الشوكولاتة باسم طويل لاختبار العرض',
              'طبق فاكهة موسمية',
              'طبق الشيف اليومي',
            ][i]
          : name,
      description: lang === 'ar' ? 'وجبة طازجة محضرة في مطبخ الفندق.' : description,
      allergenDisclosure: i === 0 ? 'Prepared with peanuts.' : null,
      priceMinor: String(price),
      regularPriceMinor: String(i === 0 ? 250000 : price),
      promotion: i === 0 ? { id: uuid(1, '8'), name: 'Chef’s offer', endsAt: null } : null,
      currency: 'NGN',
      ...(i === 0 && options.gallery
        ? {
            photos: [
              { url: 'https://menu.fixture.test/photo-1.svg', alt: 'Front of the dish' },
              { url: 'https://menu.fixture.test/second-view.svg', alt: 'Side of the dish' },
            ],
            photoFit: 'contain',
          }
        : {}),
      imageUrl: i === 7 ? null : `https://menu.fixture.test/photo-${i + 1}.svg`,
      allergenTags: allergens,
      dietaryTags: dietary,
      category: category < 0 ? null : { ...categories[category] },
      available,
      daypart: ['all_day'],
      featured: i === 0,
      kitchenStation: 'general',
      modifierGroups: i === 0 ? modifiers : [],
      recommendations: [],
    }));
  }
  function cart() {
    const subtotal = cartItems.reduce((sum, item) => sum + Number(item.linePriceMinor), 0);
    return {
      cartId: uuid(1, '9'),
      currency: 'NGN',
      items: cartItems,
      totals: {
        itemsSubtotal: String(subtotal),
        ofWhichVat: '0',
        serviceCharge: options.seedCart && cartItems.length ? '10000' : '0',
        gratuity: options.seedCart && cartItems.length ? '5000' : null,
        total: String(subtotal + (options.seedCart && cartItems.length ? 15000 : 0)),
      },
    };
  }
  function send(res, body, status = 200) {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  }
  async function read(req) {
    let data = '';
    for await (const chunk of req) data += chunk;
    return data ? JSON.parse(data) : {};
  }
  async function handle(req, res, url) {
    if (url.pathname === '/fixture/menu') {
      options = await read(req);
      language = options.rtl ? 'ar' : 'en';
      currency = options.currency ?? 'NGN';
      requests = [];
      cartItems = options.seedCart
        ? [
            line(
              items(language)[0],
              {
                outletMenuItemId: uuid(1),
                quantity: 2,
                selectedModifiers: [
                  { groupId: uuid(1, '5'), optionId: uuid(1, '6'), qty: 1 },
                  { groupId: uuid(2, '5'), optionId: uuid(3, '6'), qty: 1 },
                ],
                notes: 'Dressing on the side',
                allergenConflictWarnings: ['peanuts'],
                allergenAcknowledgements: ['peanuts'],
              },
              0,
            ),
            line(
              items(language)[1],
              { outletMenuItemId: uuid(2), quantity: 1, selectedModifiers: [], notes: null },
              1,
            ),
          ]
        : [];
      send(res, { ok: true });
      return;
    }
    if (url.pathname === '/api/v1/service/catalogue') {
      send(
        res,
        ['waiter', 'bill', 'housekeeping', 'towels', 'concierge', 'spa'].map((type) => ({
          type,
          available: true,
          priceMinor: 0,
          currency: 'NGN',
          outletMenuItemId: null,
        })),
      );
      return;
    }
    if (url.pathname === '/fixture/requests') {
      send(res, requests);
      return;
    }
    if (req.method !== 'GET') {
      const body = await read(req);
      requests.push({
        path: url.pathname,
        method: req.method,
        idempotencyKey: req.headers['idempotency-key'],
        body,
        session: req.headers['x-guest-session'],
      });
      if (url.pathname === '/api/v1/orders') {
        if (options.orderDelay)
          await new Promise((resolve) => setTimeout(resolve, options.orderDelay));
        if (options.orderFailure) {
          const failure = options.orderFailure;
          options.orderFailure = false;
          send(
            res,
            {
              error: {
                code: failure === 409 ? 'IDEMPOTENCY_KEY_REUSED' : 'TEMPORARY',
                message: 'Checkout temporarily unavailable',
              },
            },
            Number(failure) || 503,
          );
          return;
        }
        const order = {
          id: uuid(1, '8'),
          number: 'ORDER-001',
          status: 'placed',
          revision: 1,
          currency: 'NGN',
          scheduledFor: body.scheduledFor,
          items: [],
          totalsMinor: cart().totals,
        };
        send(res, {
          order,
          firs: null,
          etaSeconds: 900,
          status: 'placed',
          payment: { capturedMinor: '0', outstandingMinor: cart().totals.total, partCount: 0 },
        });
        return;
      }
      if (url.pathname === '/api/v1/payments/intent') {
        if (options.paymentFailure) {
          options.paymentFailure = false;
          send(
            res,
            { error: { code: 'TEMPORARY', message: 'Payment temporarily unavailable' } },
            503,
          );
          return;
        }
        send(res, {
          paymentId: uuid(2, '8'),
          provider: 'paystack',
          providerRef: 'fixture',
          clientSecret: null,
          checkoutUrl: 'https://payment.fixture.test/secure',
          status: 'pending',
          amountMinor: String(body.amountMinor ?? cart().totals.total),
          currency: 'NGN',
        });
        return;
      }
      if (url.pathname === '/api/v1/session/preferences' && options.failPreferences) {
        options.failPreferences = false;
        send(res, { error: { code: 'TEMPORARY', message: 'Preferences unavailable' } }, 503);
        return;
      }
      if (url.pathname === '/api/v1/session/currency') {
        if (options.failCurrency) {
          options.failCurrency = false;
          send(res, { error: { code: 'TEMPORARY', message: 'Currency update unavailable' } }, 503);
          return;
        }
        currency = body.currency;
      }
      if (url.pathname === '/api/v1/session/language') language = body.language;
      if (url.pathname === '/api/v1/cart/items') {
        if (options.cartDelay)
          await new Promise((resolve) => setTimeout(resolve, options.cartDelay));
        if (options.cartFailure) {
          options.cartFailure = false;
          send(
            res,
            {
              error: {
                code: 'TEMPORARY',
                message: 'The kitchen connection is unavailable. Please retry.',
              },
            },
            503,
          );
          return;
        }
        if (
          options.conflicts &&
          !options.conflicts.every((tag) => body.allergenAcknowledgements?.includes(tag))
        ) {
          send(
            res,
            {
              error: {
                code: 'ALLERGEN_ACK_REQUIRED',
                message: 'Review allergen conflicts',
                details: { conflicts: options.conflicts },
              },
            },
            409,
          );
          return;
        }
        const item = items().find((item) => item.id === body.outletMenuItemId);
        if (!item) {
          send(res, {}, 404);
          return;
        }
        cartItems.push(line(item, body, cartItems.length));
        send(res, cart());
        return;
      }
      if (url.pathname.startsWith('/api/v1/cart/items/')) {
        if (options.mutationDelay)
          await new Promise((resolve) => setTimeout(resolve, options.mutationDelay));
        if (options.failMutation) {
          options.failMutation = false;
          send(
            res,
            {
              error: { code: 'TEMPORARY', message: 'Cart update unavailable. Reload to confirm.' },
            },
            503,
          );
          return;
        }
        const index = cartItems.findIndex((item) => item.id === url.pathname.split('/').at(-1));
        if (index < 0) {
          send(res, { error: { code: 'ITEM_NOT_FOUND', message: 'Cart item not found' } }, 404);
          return;
        }
        if (req.method === 'DELETE') cartItems.splice(index, 1);
        else {
          if (
            options.requiredAck &&
            !options.requiredAck.every((tag) => body.allergenAcknowledgements?.includes(tag))
          ) {
            send(
              res,
              {
                error: {
                  code: 'ALLERGEN_ACK_REQUIRED',
                  message: 'Review allergen conflicts',
                  details: { conflicts: options.requiredAck },
                },
              },
              409,
            );
            return;
          }
          const saved = cartItems[index],
            item = items(language).find((item) => item.id === saved.outletMenuItemId);
          cartItems[index] = line(
            item,
            {
              ...saved,
              ...body,
              allergenConflictWarnings: [
                ...new Set([
                  ...(saved.allergenConflictWarnings ?? []),
                  ...(options.requiredAck ?? []),
                ]),
              ],
            },
            index,
          );
          if (options.requiredAck?.every((tag) => body.allergenAcknowledgements?.includes(tag)))
            options.validation = null;
          if (options.validation?.errors?.every((value) => value.code === 'PRICE_CHANGED'))
            options.validation = null;
        }
        send(res, cart());
        return;
      }
      if (url.pathname === '/api/v1/cart/validate') {
        if (options.validationDelay)
          await new Promise((resolve) => setTimeout(resolve, options.validationDelay));
        send(
          res,
          options.validation ?? { valid: true, errors: [], requiredAllergenAcknowledgements: [] },
        );
        return;
      }
      if (url.pathname === '/api/v1/service/requests') {
        send(res, {
          id: uuid(1, '8'),
          outletId: '22222222-2222-4222-8222-222222222222',
          ...body,
          status: 'open',
          locationLabel: 'Table 12',
          assignedSection: null,
          assignedStaffId: null,
          createdAt: new Date().toISOString(),
        });
        return;
      }
      if (url.pathname === '/api/v1/reservations/handoff') {
        send(res, { url: 'https://booking.fixture.test/stay' });
        return;
      }
      send(res, { ok: true });
      return;
    }
    if (url.pathname === '/api/v1/session/context') {
      send(res, context());
      return;
    }
    if (url.pathname === '/api/v1/cart') {
      send(res, cart());
      return;
    }
    const lang = url.searchParams.get('lang') ?? language;
    if (url.pathname.startsWith('/api/v1/menu/item/')) {
      const item = items(lang).find((item) => item.id === url.pathname.split('/').at(-1));
      if (!item) {
        send(res, {}, 404);
        return;
      }
      const complex = groupsFor(item);
      send(res, {
        ...item,
        modifierGroups: complex,
        is86d: !item.available,
        context: context(),
        ...options.detail,
      });
      return;
    }
    const excludes = url.searchParams.get('filter')?.split(',').filter(Boolean) ?? [],
      dietary = url.searchParams.get('dietary')?.split(',').filter(Boolean) ?? [];
    send(res, {
      propertyId: base.propertyId,
      outletId: '22222222-2222-4222-8222-222222222222',
      outletName: 'Restaurant',
      outletType: 'restaurant',
      language: lang,
      languages: ['en', 'ar'],
      timeZone: 'Africa/Lagos',
      daypart: 'all_day',
      availableDayparts: ['all_day'],
      paused: !!options.paused,
      pausedReason: options.paused ? 'Kitchen break' : null,
      allergenPolicy: { standard: 'custom', tags: ['milk', 'peanuts', 'fish', 'eggs', 'gluten'] },
      categories,
      items: options.empty
        ? []
        : items(lang).filter(
            (item) =>
              !item.allergenTags.some((tag) => excludes.includes(tag)) &&
              dietary.every((tag) => item.dietaryTags.includes(tag)),
          ),
      context: context(),
    });
  }
  return (req, res) => {
    const url = new URL(req.url, 'http://fixture.invalid');
    const publicFixture =
      url.pathname.startsWith('/fixture/menu') || url.pathname === '/fixture/requests';
    const mutation =
      (req.method !== 'GET' &&
        [
          'orders',
          'payments/intent',
          'session/preferences',
          'session/language',
          'session/currency',
          'cart/items',
          'cart/validate',
          'service/requests',
          'reservations/handoff',
        ].some((path) => url.pathname === '/api/v1/' + path)) ||
      (options.rich && req.method !== 'GET' && url.pathname.startsWith('/api/v1/cart/items/'));
    const menuRead =
      options.rich &&
      (url.pathname === '/api/v1/service/catalogue' ||
        url.pathname === '/api/v1/session/context' ||
        url.pathname === '/api/v1/cart' ||
        url.pathname.startsWith('/api/v1/menu'));
    if (!publicFixture && !mutation && !menuRead) return false;
    void handle(req, res, url).catch((error) =>
      send(res, { error: { code: 'FIXTURE_ERROR', message: error.message } }, 500),
    );
    return true;
  };
}
