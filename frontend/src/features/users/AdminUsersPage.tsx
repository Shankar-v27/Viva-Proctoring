import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, UserCheck, UserPlus, UserX } from 'lucide-react';
import { adminCreateUser, adminListUsers, adminUpdateUserStatus } from '@/lib/api/endpoints';
import { extractErrorMessage } from '@/lib/api/client';
import { useToast } from '@/hooks/useToast';
import { Badge, Panel, SectionHeader } from '@/components/ui/Primitives';

export const AdminUsersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'TEACHER' | 'ADMIN'>('TEACHER');

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: adminListUsers,
  });

  const createMut = useMutation({
    mutationFn: adminCreateUser,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      pushToast({ title: `Created ${created.role} account (${created.username})`, variant: 'success' });
      setUsername('');
      setFullName('');
      setEmail('');
      setPassword('');
    },
    onError: (err) => pushToast({ title: 'Create user failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const statusMut = useMutation({
    mutationFn: ({ userId, active }: { userId: string; active: boolean }) =>
      adminUpdateUserStatus(userId, active),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      pushToast({ title: 'Updated user status', variant: 'success' });
    },
    onError: (err) => pushToast({ title: 'Status update failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const users = usersQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">User & Role Administration</h1>
        <p className="text-xs text-muted mt-1">Administrator-only account provisioning and activation control.</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Panel className="p-5">
          <SectionHeader title="Create Staff Account" subtitle="ADMIN or TEACHER access" />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate({
                username: username.trim(),
                fullName: fullName.trim(),
                email: email.trim() || undefined,
                password,
                role,
              });
            }}
            className="space-y-3 mt-4"
          >
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
            />
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email (optional)"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
            />
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (min 6 chars)"
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'TEACHER' | 'ADMIN')}
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
            >
              <option value="TEACHER">TEACHER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            <button
              type="submit"
              disabled={createMut.isPending}
              className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold py-2.5 flex items-center justify-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              Create Management Account
            </button>
          </form>
        </Panel>

        <Panel className="lg:col-span-2 p-5">
          <SectionHeader title={`Accounts (${users.length})`} subtitle="All management and student accounts" />
          <div className="overflow-x-auto mt-3">
            <table className="w-full text-xs text-left">
              <thead className="text-muted border-b border-border">
                <tr>
                  <th className="py-2 pr-3">Username</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.userId}>
                    <td className="py-2.5 pr-3 font-mono text-ink">{u.username}</td>
                    <td className="py-2.5 pr-3 text-ink">{u.fullName}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={u.role === 'ADMIN' ? 'violet' : u.role === 'TEACHER' ? 'cyan' : 'emerald'}>
                        <Shield className="w-3 h-3 mr-1" />
                        {u.role}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={u.active ? 'emerald' : 'rose'}>
                        {u.active ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => statusMut.mutate({ userId: u.userId, active: !u.active })}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-elevated hover:bg-subtle px-2.5 py-1 text-[11px] text-ink"
                      >
                        {u.active ? (
                          <>
                            <UserX className="w-3 h-3 text-rose-300" /> Disable
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3 h-3 text-emerald-300" /> Enable
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
};
