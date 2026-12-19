import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, UserCheck, UserPlus, UserX } from 'lucide-react';
import { adminCreateUser, adminListUsers, adminUpdateUserStatus } from '@/lib/api/endpoints';
import { extractErrorMessage } from '@/lib/api/client';
import { useToast } from '@/hooks/useToast';
import { Badge, Button, PageHeader, Panel, SectionHeader } from '@/components/ui/Primitives';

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
      <PageHeader
        title="User & Role Administration"
        description="Administrator-only account provisioning and activation controls for staff and student accounts."
      />

      <div className="grid lg:grid-cols-12 gap-5">
        <Panel className="lg:col-span-4 p-5 h-fit">
          <SectionHeader title="Create Staff Account" subtitle="ADMIN or TEACHER portal access" />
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
            className="space-y-3.5 mt-4"
          >
            <div>
              <label className="ui-label" htmlFor="new-user-username">Username</label>
              <input
                id="new-user-username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. prof.sharma"
                className="ui-input"
              />
            </div>
            <div>
              <label className="ui-label" htmlFor="new-user-name">Full Name</label>
              <input
                id="new-user-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="ui-input"
              />
            </div>
            <div>
              <label className="ui-label" htmlFor="new-user-email">Email (optional)</label>
              <input
                id="new-user-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@college.edu"
                className="ui-input"
              />
            </div>
            <div>
              <label className="ui-label" htmlFor="new-user-password">Password</label>
              <input
                id="new-user-password"
                required
                type="password"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="ui-input"
              />
            </div>
            <div>
              <label className="ui-label" htmlFor="new-user-role">Role</label>
              <select
                id="new-user-role"
                value={role}
                onChange={(e) => setRole(e.target.value as 'TEACHER' | 'ADMIN')}
                className="ui-select w-full"
              >
                <option value="TEACHER">TEACHER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
            <Button type="submit" variant="primary" disabled={createMut.isPending} className="w-full">
              <UserPlus className="w-4 h-4" />
              {createMut.isPending ? 'Creating…' : 'Create Management Account'}
            </Button>
          </form>
        </Panel>

        <Panel className="lg:col-span-8 overflow-hidden">
          <div className="p-5 pb-3 border-b border-border">
            <SectionHeader title={`Accounts (${users.length})`} subtitle="All registered management and student accounts" />
          </div>
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.userId}>
                    <td className="font-mono text-xs font-medium text-ink">{u.username}</td>
                    <td className="text-ink">{u.fullName}</td>
                    <td>
                      <Badge variant={u.role === 'ADMIN' ? 'brand' : u.role === 'TEACHER' ? 'neutral' : 'success'}>
                        <Shield className="w-3 h-3" />
                        {u.role}
                      </Badge>
                    </td>
                    <td>
                      <Badge variant={u.active ? 'success' : 'critical'}>
                        {u.active ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => statusMut.mutate({ userId: u.userId, active: !u.active })}
                      >
                        {u.active ? (
                          <>
                            <UserX className="w-3.5 h-3.5 text-state-critical" />
                            Disable
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5 text-state-success" />
                            Enable
                          </>
                        )}
                      </Button>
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
