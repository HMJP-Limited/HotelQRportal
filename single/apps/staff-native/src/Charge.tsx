import React from 'react';
import { View } from 'react-native';
import { Text, useLanguage } from './locale';
import { Button, Field, money, s } from './ui';
import type { ChargeControl } from './pilot29';
export function Charge({
  value,
  currency,
  count,
  setCount,
  reason,
  waive,
}: {
  value: ChargeControl;
  currency: string;
  count: string;
  setCount: (v: string) => void;
  reason: string | null;
  waive: (v: string | null) => void;
}) {
  const { t } = useLanguage();
  const rate = value.rate;
  if (!rate && !value.canWaive) return null;
  const noun = rate?.type === 'tray' ? 'Trays' : 'People';
  const amount = Number(count);
  return (
    <View style={s.card}>
      {rate && (
        <>
          <Text style={s.h}>
            {t(noun)} · {money(rate.value, currency)}
          </Text>
          <View style={s.row}>
            <Button
              light
              title="−"
              disabled={amount <= 1}
              onPress={() => setCount(String(amount - 1))}
            />
            <View style={s.fill}>
              <Field
                label={noun}
                keyboardType="number-pad"
                value={count}
                maxLength={2}
                onChangeText={(v) => setCount(v.replace(/\D/g, ''))}
              />
            </View>
            <Button
              light
              title="+"
              disabled={amount >= 99}
              onPress={() => setCount(String(amount + 1))}
            />
          </View>
          <Text style={s.text}>
            {value.input.serviceUnits
              ? count +
                ' × ' +
                money(rate.value, currency) +
                ' = ' +
                money(value.input.waiverReason ? 0 : amount * rate.value, currency)
              : t('Enter a count from 1 to 99')}
          </Text>
        </>
      )}
      {value.canWaive && (
        <>
          <Button
            light
            small
            title={reason === null ? 'Exempt service charge' : 'Remove exemption'}
            onPress={() => waive(reason === null ? '' : null)}
          />
          {reason !== null && (
            <Field
              label="Exemption reason (5+ characters)"
              value={reason}
              maxLength={200}
              onChangeText={waive}
            />
          )}
        </>
      )}
    </View>
  );
}
