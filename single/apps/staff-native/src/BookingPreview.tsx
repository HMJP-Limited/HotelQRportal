import React from 'react';
import { View } from 'react-native';
import { Text } from './locale';
import { Button, Choice, Field, s } from './ui';
import { quoteSources, changeLabel } from '../../../packages/contracts/src/reception';
import { useDeskQuote, type QuoteProps } from '../../staff/src/lib/use-desk-quote';
export function BookingPreview(p: QuoteProps) {
  const q = useDeskQuote(p);
  const input = (key: string, label: string) => (
    <Field label={label} value={q.form[key] || ''} onChangeText={(v) => q.field(key, v)} />
  );
  return (
    <View style={s.card}>
      <Text style={s.cap}>
        {p.target
          ? 'Preview change · ' + p.target.reference
          : p.walk
            ? 'Walk-in'
            : 'Enquiry and quote'}
      </Text>
      {q.busy ? (
        <Text>Checking request…</Text>
      ) : (
        <>
          <Button title="Close quote" onPress={p.close} light />
          {q.dates.slice(0, q.compare ? 2 : 1).map((d, i) => (
            <View key={i}>
              {(['start', 'end'] as const).map((k) => (
                <Field
                  key={k}
                  label={(k === 'start' ? 'Arrival ' : 'Departure ') + (i + 1) + ' · YYYY-MM-DD'}
                  value={d[k]}
                  onChangeText={(v) => q.change(i, k, v)}
                />
              ))}
            </View>
          ))}
          <Field label="Guests" value={q.guests} onChangeText={q.setGuests} />
          <Button
            light
            title={q.compare ? 'Use one date range' : 'Compare dates'}
            onPress={() => q.setCompare(!q.compare)}
          />
          <Button title="Check availability" onPress={q.preview} />
          {q.results.map((r, i) => (
            <View key={i}>
              <Text>
                Option {i + 1} · {q.dates[i]!.start} → {q.dates[i]!.end}
              </Text>
              {!r.offers.length && <Text>No rooms available.</Text>}
              {r.offers.map((o) => (
                <Button
                  key={o.room + o.plan}
                  light={q.selection?.offer !== o}
                  title={
                    'Room ' +
                    o.number +
                    ' · ' +
                    o.plan +
                    ' · ' +
                    changeLabel(r, o) +
                    (o.restricted ? ' · Approval required' : '')
                  }
                  onPress={() => q.pick({ index: i, offer: o })}
                />
              ))}
            </View>
          ))}
          {q.selection && (
            <>
              <Text>
                Option {q.selection.index + 1} · Room {q.selection.offer.number} ·{' '}
                {changeLabel(q.results[q.selection.index]!, q.selection.offer)}
              </Text>
              {p.target ? (
                input('consentRef', 'Guest consent reference')
              ) : (
                <>
                  <Choice
                    label="Source"
                    items={quoteSources.map((id) => ({ id, name: id }))}
                    value={q.form.source!}
                    set={(v) => q.field('source', v)}
                  />
                  {input('reference', 'Booking reference')}
                  {input('contactRef', 'Contact record code')}
                  {input('termsRef', 'Terms record code')}
                  {input('minutes', 'Hold minutes (5–1440)')}
                </>
              )}
              {input('reason', 'Decision reason')}
              {p.target ? (
                <Button
                  title="Confirm reviewed change"
                  disabled={q.selection.offer.restricted}
                  onPress={() => q.submit('Amend')}
                />
              ) : (
                <>
                  <Button title="Save enquiry" onPress={() => q.submit('Enquiry')} />
                  <Button
                    title="Place hold"
                    disabled={q.selection.offer.restricted}
                    onPress={() => q.submit('Hold')}
                  />
                </>
              )}
            </>
          )}
          {q.error && <Text>{q.error}</Text>}
        </>
      )}
    </View>
  );
}
