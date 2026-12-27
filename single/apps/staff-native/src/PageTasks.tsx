import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from './locale';
import { Button, Choice, Field, s, useWork, useFeed, pretty } from './ui';
import {
  STAFF_TASKS,
  propertyTask,
  staffTaskKeys,
  tasksForPath,
  type StaffTask,
} from '../../../packages/contracts/src/staff-tasks';
import {
  STAFF_PORTAL_PAGES,
  staffGroupIdentity,
  canOpenStaffPage,
} from '../../../packages/contracts/src/staff-permissions';
const routes = [...new Set(staffTaskKeys.map((k) => STAFF_TASKS[k][0]))];
type Person = {
  id: string;
  name: string;
  role: string;
  userId: string;
  outletId: string | null;
  outlet: string | null;
  revision: number;
  tasks: StaffTask[];
};
export function PageTasks() {
  const { o } = useWork();
  const [path, pick] = useState<string>('/assisted-orders');
  const page = STAFF_PORTAL_PAGES.find((v) => v.to === path);
  const view = path.endsWith('/inventory')
    ? 'inventory'
    : path.endsWith('/sku')
      ? 'sku'
      : 'standard';
  const { data, status } = useFeed(
    '/staff/page-access/' + o.propertyId + '?view=' + view + '&path=' + encodeURIComponent(path),
  );
  const [query, find] = useState('');
  return (
    <>
      <Choice
        label="Staff workspace"
        value={path}
        set={pick}
        items={routes.map((id) => ({
          id,
          name: STAFF_PORTAL_PAGES.find((p) => p.to === id)?.label || pretty(id.split('/').pop()!),
        }))}
      />
      {status}
      {data?.propertyId === o.propertyId && (
        <>
          <Text style={s.h}>Access groups</Text>
          {page &&
            data.groups.map((g: any) => (
              <Text key={g.role} style={s.small}>
                {pretty(g.role)} · {g.members} ·{' '}
                {canOpenStaffPage(staffGroupIdentity(g.role), page)
                  ? 'Default access'
                  : 'Additional tasks only'}
              </Text>
            ))}
          <Text style={s.h}>Individual access</Text>
          <Text style={s.small}>
            Grants add tasks within an existing assignment. Removing a grant keeps the role’s
            standard permissions. Payment and approval rules still apply.
          </Text>
          <Field label="Find operator or outlet" value={query} onChangeText={find} />
          {data.assignments
            .filter((p: Person) =>
              [p.name, p.role, p.outlet]
                .join(' ')
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
            )
            .map((p: Person) => (
              <Grant key={path + p.id + p.revision} person={p} path={path} />
            ))}
        </>
      )}
    </>
  );
}
function Grant({ person: p, path }: { person: Person; path: string }) {
  const { client, o, refresh } = useWork();
  const [open, show] = useState(false),
    [tasks, select] = useState(p.tasks),
    [reason, edit] = useState('');
  const choices = tasksForPath(path).filter((k) => !p.outletId || !propertyTask(k));
  const changed = choices.some((k) => tasks.includes(k) !== p.tasks.includes(k));
  if (!choices.length) return null;
  return (
    <View style={s.card}>
      <Text style={s.h}>{p.name}</Text>
      <Text style={s.small}>
        {pretty(p.role)} · {p.outlet || 'Entire property'}
      </Text>
      <Button
        small
        light
        title={open ? 'Close' : 'Additional tasks · ' + p.tasks.length}
        onPress={() => show(!open)}
      />
      {open && (
        <>
          {choices.map((k) => (
            <Button
              key={k}
              small
              light={!tasks.includes(k)}
              title={(tasks.includes(k) ? '✓ ' : '+ ') + STAFF_TASKS[k][1]}
              onPress={() =>
                select(tasks.includes(k) ? tasks.filter((v) => v !== k) : [...tasks, k])
              }
            />
          ))}
          <Field label="Reason for change" value={reason} onChangeText={edit} />
          <Button
            disabled={!changed || reason.trim().length < 4}
            title="Verify and save access"
            onPress={async () => {
              const { id: assignmentId, userId, role, outletId, revision } = p;
              await client.saveTasks(o, {
                path,
                assignmentId,
                userId,
                role,
                outletId,
                revision,
                tasks,
                reason: reason.trim(),
              });
              show(false);
              refresh();
            }}
          />
        </>
      )}
    </View>
  );
}
