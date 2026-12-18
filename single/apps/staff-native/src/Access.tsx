import { formats } from './i18n';
import { Text, Alert } from './locale';
import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { Field, Choice, Button, Sheet, s, useWork } from './ui';
import { send, origin } from './client';

function staffLink(link: string) {
  const url = new URL(link.trim());
  if (url.origin !== origin || url.username || url.password)
    throw Error('Use a secure link issued by this hotel.');
  return url;
}

export function Activation({ close, initial = '' }: { close: () => void; initial?: string }) {
  const [link, set] = useState(initial),
    [user, load] = useState<any>(),
    [values, edit] = useState<Record<string, string>>({});
  const field = (key: string, label: string, password = false) => (
    <Field
      key={key}
      label={label}
      value={values[key] ?? ''}
      secureTextEntry={password}
      autoComplete={password ? 'new-password' : 'off'}
      onChangeText={(v) => edit({ ...values, [key]: v })}
    />
  );
  return (
    <Sheet title="Set your password" close={close}>
      {!user ? (
        <>
          <Field
            label="Invitation or password reset link"
            secureTextEntry
            autoComplete="off"
            value={link}
            onChangeText={set}
          />
          <Button
            title="Check link"
            onPress={async () => {
              const url = staffLink(link);
              const token = new URLSearchParams(url.hash.slice(1)).get('token');
              if (url.pathname !== '/activate' || !token) throw Error('Paste the complete link');
              const context = await send('/auth/credentials/inspect', '', { token });
              load({ ...context, token });
              set('');
              edit({
                name: context.name,
                department: context.profile?.department ?? '',
                jobTitle: context.profile?.jobTitle ?? '',
                employeeNumber: context.profile?.employeeNumber ?? '',
              });
            }}
          />
        </>
      ) : (
        <>
          <Text style={s.h}>{user.hotelName}</Text>
          <Text style={s.text}>
            {user.email} · Expires {new Date(user.expiresAt).toLocaleString(formats())}
          </Text>
          {user.purpose === 'invite' && user.profile && (
            <>
              {field('name', 'Name')}
              {field('phoneNumber', 'Phone number')}
              {field('employeeNumber', 'Employee number')}
              {['department', 'jobTitle'].map((key) => (
                <Choice
                  key={key}
                  label={key === 'department' ? 'Department' : 'Job title'}
                  value={values[key] ?? ''}
                  items={(user.profile[key + 's'] ?? []).map((id: string) => ({ id, name: id }))}
                  set={(v) => edit({ ...values, [key]: v })}
                />
              ))}
            </>
          )}
          {field('password', 'New password · 12 characters minimum', true)}
          {field('repeat', 'Confirm password', true)}
          <Button
            title="Save password"
            onPress={async () => {
              const { password, repeat, ...profile } = values;
              if (!password || password.length < 12 || password !== repeat)
                throw Error('Check the length and confirmation.');
              const result = await send('/auth/credentials/complete', '', {
                token: user.token,
                password,
                ...(user.purpose === 'invite' && user.profile
                  ? {
                      profile: Object.fromEntries(
                        Object.entries(profile).filter(([, v]) => v?.trim()),
                      ),
                    }
                  : {}),
              });
              close();
              Alert.alert(
                'Password saved',
                result.mfaEnrollmentRequired
                  ? 'Sign in to set up your authenticator.'
                  : 'Sign in with the new password.',
              );
            }}
          />
        </>
      )}
    </Sheet>
  );
}

export function MCP() {
  const { client, o } = useWork();
  const [link, set] = useState(''),
    [review, load] = useState<any>(),
    [outlet, choose] = useState('');
  const root = '/staff/mcp/';
  const reset = () => {
    load(undefined);
    choose('');
    set('');
  };
  async function decide(allow: boolean) {
    if (Date.now() > review.until) throw Error('Review expired. Open the link again.');
    if (review.request) {
      const result = await client.api(root + 'consent', {
        request: review.request,
        outletId: outlet === 'property' ? null : outlet || null,
        allow,
      });
      reset();
      const target = new URL(result.redirect),
        registered = new URL(review.redirect);
      if (
        target.protocol !== 'https:' ||
        target.origin !== registered.origin ||
        target.pathname !== registered.pathname
      )
        throw Error('Continue in the approved MCP client.');
      await Linking.openURL(target.href);
    } else {
      const result = await client.api(root + 'actions/' + review.action, { approve: allow });
      reset();
      Alert.alert('Request updated', result.status);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.h}>MCP requests</Text>
      {!review ? (
        <>
          <Field
            label="Staff connection or action link"
            secureTextEntry
            value={link}
            onChangeText={set}
            autoComplete="off"
          />
          <Button
            light
            title="Review request"
            onPress={async () => {
              const url = staffLink(link),
                request = url.searchParams.get('mcp_connect'),
                action = url.searchParams.get('mcp_action');
              if (
                url.pathname !== '/' ||
                !!request === !!action ||
                (!request && !/^[a-f0-9-]{36}$/i.test(action ?? ''))
              )
                throw Error('Use the original staff approval link.');
              const r = await (request
                ? client.api(root + 'connection', { request })
                : client.api(root + 'actions/' + action));
              if (action && r.status !== 'pending') throw Error('Request is ' + r.status);
              load({
                ...r,
                request,
                action,
                until: Math.min(Date.now() + 300000, action ? Date.parse(r.expiresAt) : Infinity),
              });
              set('');
            }}
          />
        </>
      ) : (
        <>
          <Text style={s.text}>{review.client}</Text>
          {review.request ? (
            <>
              <Text style={s.small}>
                {review.redirect} · {review.groups.join(', ')}
              </Text>
              <Choice
                label="Access scope"
                items={[
                  ...review.outlets.filter((x: any) => x.id === o.id),
                  ...(review.propertyWide ? [{ id: 'property', name: 'Entire property' }] : []),
                ]}
                value={outlet}
                set={choose}
              />
            </>
          ) : (
            <>
              <Text style={s.text}>
                {review.tool} · {new Date(review.expiresAt).toLocaleString(formats())}
              </Text>
              <Text selectable style={s.small}>
                {JSON.stringify(review.preview, null, 2)}
              </Text>
              <Text selectable style={s.small}>
                {JSON.stringify(review.input, null, 2)}
              </Text>
            </>
          )}
          <Button
            title={review.request ? 'Allow connection' : 'Confirm action'}
            disabled={!!review.request && !outlet}
            onPress={() => decide(true)}
          />
          <Button title="Decline" danger onPress={() => decide(false)} />
          <Button title="Close" light onPress={reset} />
        </>
      )}
    </View>
  );
}
