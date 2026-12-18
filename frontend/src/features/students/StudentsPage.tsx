import React, { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, FileSpreadsheet, Plus, Search, Upload, UserCheck, UserX, Users } from 'lucide-react';
import {
  bulkCreateStudentsCsv,
  createStudent,
  getStudents,
  updateStudent,
  uploadStudentPhoto,
} from '@/lib/api/endpoints';
import { extractErrorMessage } from '@/lib/api/client';
import { useToast } from '@/hooks/useToast';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';
import type { StudentResponse } from '@/types/api';

export const StudentsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [search, setSearch] = useState('');
  const [studentId, setStudentId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [password, setPassword] = useState('');
  const [editing, setEditing] = useState<StudentResponse | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDepartment, setEditDepartment] = useState('');

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoTargetId, setPhotoTargetId] = useState<string | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['students', search],
    queryFn: () => getStudents(search.trim() || undefined),
  });

  const createMut = useMutation({
    mutationFn: createStudent,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      pushToast({ title: `Registered ${created.name} (${created.studentId})`, variant: 'success' });
      setStudentId('');
      setName('');
      setEmail('');
      setDepartment('');
      setPassword('');
    },
    onError: (err) => pushToast({ title: 'Registration failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const bulkMut = useMutation({
    mutationFn: bulkCreateStudentsCsv,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      pushToast({
        title: `CSV import complete`,
        description: `Imported ${res.createdCount} student(s), skipped ${res.skippedCount}`,
        variant: 'success',
      });
    },
    onError: (err) => pushToast({ title: 'CSV import failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof updateStudent>[1] }) =>
      updateStudent(id, payload),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      pushToast({ title: `Updated ${updated.studentId}`, variant: 'success' });
      setEditing(null);
    },
    onError: (err) => pushToast({ title: 'Update failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const photoMut = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => uploadStudentPhoto(id, file),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      pushToast({ title: `Enrollment photo saved for ${updated.studentId}`, variant: 'success' });
      setPhotoTargetId(null);
    },
    onError: (err) => pushToast({ title: 'Photo upload failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const students = useMemo(() => studentsQuery.data ?? [], [studentsQuery.data]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    createMut.mutate({
      studentId: studentId.trim(),
      name: name.trim(),
      email: email.trim() || undefined,
      department: department.trim() || undefined,
      password: password.trim() || undefined,
    });
  };

  const openEdit = (s: StudentResponse) => {
    setEditing(s);
    setEditName(s.name);
    setEditEmail(s.email || '');
    setEditDepartment(s.department || '');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Student Management</h1>
          <p className="text-xs text-muted mt-1">
            Register candidates individually or via CSV, manage portal activation, and upload enrollment photographs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) bulkMut.mutate(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            disabled={bulkMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface hover:bg-elevated px-3.5 py-2 text-xs font-semibold text-ink transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-cyan-300" />
            {bulkMut.isPending ? 'Importing CSV...' : 'Bulk CSV Import'}
          </button>
        </div>
      </div>

      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && photoTargetId) {
            photoMut.mutate({ id: photoTargetId, file });
          }
          e.target.value = '';
        }}
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <Panel className="lg:col-span-1 p-5">
          <SectionHeader title="Register Student" subtitle="Auto-provisions Student Portal login" />
          <form onSubmit={handleCreate} className="space-y-3 mt-4">
            <div>
              <label className="text-xs text-muted block mb-1">Student ID *</label>
              <input
                required
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. STU-204"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Full Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Diya Nair"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@college.edu"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Department</label>
              <input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Computer Science"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Initial Password (optional)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Defaults to Student@123"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={createMut.isPending}
              className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-semibold py-2.5 flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {createMut.isPending ? 'Registering...' : 'Register Student'}
            </button>
            <p className="text-[11px] text-muted">
              CSV columns: <code className="text-ink">studentId,name,email,department,password</code>
            </p>
          </form>
        </Panel>

        <Panel className="lg:col-span-2 p-5">
          <SectionHeader
            title={`Registered Students (${students.length})`}
            subtitle="Search, edit profile, or upload enrollment photo"
            action={
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ID, name, department..."
                  className="w-full rounded-lg border border-border bg-elevated pl-8 pr-3 py-1.5 text-xs text-ink"
                />
              </div>
            }
          />

          <div className="mt-4">
            {students.length === 0 ? (
              <EmptyState
                icon={<Users className="w-6 h-6" />}
                title="No matching students"
                description="Register a student or import a CSV roster to get started."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-muted border-b border-border">
                    <tr>
                      <th className="py-2 pr-3">Student ID</th>
                      <th className="py-2 pr-3">Name & Email</th>
                      <th className="py-2 pr-3">Department</th>
                      <th className="py-2 pr-3">Enrollment Photo</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {students.map((s) => (
                      <tr key={s.studentId} className="hover:bg-subtle/40">
                        <td className="py-2.5 pr-3 font-mono font-semibold text-ink">{s.studentId}</td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-ink">{s.name}</p>
                          {s.email && <p className="text-[11px] text-muted">{s.email}</p>}
                        </td>
                        <td className="py-2.5 pr-3 text-muted">{s.department || '—'}</td>
                        <td className="py-2.5 pr-3">
                          {s.enrollmentPhotoUploaded ? (
                            <Badge variant="emerald">
                              <CheckCircle2 className="w-3 h-3 mr-1" /> Enrolled
                            </Badge>
                          ) : (
                            <Badge variant="amber">Pending Photo</Badge>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={s.active !== false ? 'cyan' : 'rose'}>
                            {s.active !== false ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoTargetId(s.studentId);
                              photoInputRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-elevated hover:bg-subtle px-2 py-1 text-[11px] text-ink"
                            title="Upload enrollment photo"
                          >
                            <Camera className="w-3 h-3 text-cyan-300" />
                            <Upload className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="rounded-lg border border-border bg-elevated hover:bg-subtle px-2 py-1 text-[11px] text-ink"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateMut.mutate({
                                id: s.studentId,
                                payload: { active: s.active === false },
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-elevated hover:bg-subtle px-2 py-1 text-[11px] text-ink"
                          >
                            {s.active !== false ? (
                              <>
                                <UserX className="w-3 h-3 text-rose-300" /> Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3 text-emerald-300" /> Activate
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {editing && (
            <div className="mt-5 rounded-xl border border-violet-500/30 bg-elevated/80 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-ink">Edit Profile: {editing.studentId}</p>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="text-xs text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink"
                />
                <input
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="Email"
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink"
                />
                <input
                  value={editDepartment}
                  onChange={(e) => setEditDepartment(e.target.value)}
                  placeholder="Department"
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  updateMut.mutate({
                    id: editing.studentId,
                    payload: {
                      name: editName.trim(),
                      email: editEmail.trim(),
                      department: editDepartment.trim(),
                    },
                  })
                }
                className="rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-4 py-1.5 text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
