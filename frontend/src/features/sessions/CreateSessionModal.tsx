import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Shuffle, Trash2, UserPlus, X } from 'lucide-react';
import {
  createSession,
  createStudent,
  getStudents,
  listQuestionBankItems,
  listQuestionBankPdfs,
} from '@/lib/api/endpoints';
import { registerKnownSessionId } from '@/lib/sessionRegistry';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';

const sessionSchema = z.object({
  studentId: z.string().min(2, 'Select or enter a student ID'),
  newStudentName: z.string().optional(),
  topic: z.string().min(3, 'Examination topic is required'),
  timeLimitMinutes: z.coerce.number().min(5).max(180).optional(),
  maxQuestions: z.coerce.number().min(1).max(200).optional(),
  maxFollowups: z.coerce.number().min(0).max(5).optional(),
  randomizeFromBank: z.boolean().optional(),
  questions: z
    .array(
      z.object({
        questionText: z.string().min(5, 'Question text is required'),
        questionType: z.enum(['STANDARD', 'THEORY', 'CODE']),
        referenceAnswer: z.string().optional(),
      })
    )
    .default([]),
});

type FormValues = z.infer<typeof sessionSchema>;

export const CreateSessionModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreated?: (sessionId: string) => void;
}> = ({ open, onClose, onCreated }) => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const studentsQuery = useQuery({
    queryKey: ['students'],
    queryFn: () => getStudents(),
    enabled: open,
    retry: false,
  });

  const approvedBankQuery = useQuery({
    queryKey: ['question-bank', 'approved'],
    queryFn: () => listQuestionBankItems({ status: 'APPROVED' }),
    enabled: open,
    retry: false,
  });

  const pdfsQuery = useQuery({
    queryKey: ['question-bank', 'pdfs'],
    queryFn: listQuestionBankPdfs,
    enabled: open,
    retry: false,
  });

  const [registerInline, setRegisterInline] = React.useState(false);
  const [selectedDocFilter, setSelectedDocFilter] = React.useState('');
  const [selectedBankIds, setSelectedBankIds] = React.useState<string[]>([]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(sessionSchema),
    defaultValues: {
      studentId: '',
      newStudentName: '',
      topic: 'Operating Systems',
      timeLimitMinutes: 30,
      maxQuestions: 5,
      maxFollowups: 2,
      randomizeFromBank: false,
      questions: [
        {
          questionText: 'Explain how virtual memory and page tables translate virtual addresses.',
          questionType: 'THEORY',
          referenceAnswer:
            'Virtual memory maps virtual pages to physical RAM frames using page tables managed by the OS and MMU.',
        },
      ],
    },
  });

  const watchedMaxQuestions = watch('maxQuestions');
  const approvedItems = approvedBankQuery.data ?? [];
  const filteredApprovedItems = React.useMemo(
    () =>
      selectedDocFilter
        ? approvedItems.filter((q) => q.sourceDocumentId === selectedDocFilter)
        : approvedItems,
    [approvedItems, selectedDocFilter]
  );

  const { fields, append, remove } = useFieldArray({ control, name: 'questions' });

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      if (registerInline) {
        if (!values.newStudentName || values.newStudentName.trim().length < 2) {
          throw new Error('Candidate full name is required when registering a new student');
        }
        await createStudent({
          studentId: values.studentId.trim(),
          name: values.newStudentName.trim(),
        });
      }

      const usingDocPool = Boolean(selectedDocFilter) && selectedBankIds.length === 0;
      if (values.questions.length === 0 && selectedBankIds.length === 0 && !usingDocPool) {
        throw new Error('Select Approved Question Bank items, pick a PDF pool with a Question Limit, or add a custom question');
      }

      const session = await createSession({
        studentId: values.studentId.trim(),
        topic: values.topic.trim(),
        timeLimitMinutes: values.timeLimitMinutes,
        maxQuestions: values.maxQuestions,
        maxFollowups: values.maxFollowups,
        randomizeFromBank: values.randomizeFromBank,
        questionBankIds: selectedBankIds.length > 0 ? selectedBankIds : undefined,
        sourceDocumentId: usingDocPool ? selectedDocFilter : undefined,
        questions: values.questions.map((q, idx) => ({
          questionText: q.questionText.trim(),
          orderNumber: idx + 1,
          questionType: q.questionType,
          referenceAnswer: q.referenceAnswer?.trim() || undefined,
        })),
      });
      return session;
    },
    onSuccess: (session) => {
      registerKnownSessionId(session.sessionId);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['sessions', 'known'] });
      pushToast({
        title: 'Viva session created',
        description: `${session.sessionId} initialized with ${session.questions.length} question(s) for ${session.studentId}`,
        variant: 'success',
      });
      setSelectedBankIds([]);
      reset();
      onClose();
      onCreated?.(session.sessionId);
    },
    onError: (err) => {
      const parsed = extractErrorMessage(err);
      pushToast({ title: 'Could not create session', description: parsed.message, variant: 'error' });
    },
  });

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div>
                <h2 className="text-base font-semibold text-ink">Create Viva Examination Session</h2>
                <p className="text-xs text-muted mt-0.5">
                  Persists student & question set directly in Spring Boot + PostgreSQL
                </p>
              </div>
              <button type="button" onClick={onClose} className="p-1.5 text-muted hover:text-ink">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit((vals) => mutation.mutate(vals))} className="mt-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-ink">Candidate Selection</span>
                <button
                  type="button"
                  onClick={() => setRegisterInline((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:underline"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {registerInline ? 'Select existing student' : 'Register new student'}
                </button>
              </div>

              {registerInline ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">Student ID</label>
                    <input
                      {...register('studentId')}
                      placeholder="e.g. STU-2026-01"
                      className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">Full Name</label>
                    <input
                      {...register('newStudentName')}
                      placeholder="e.g. Aarav Mehta"
                      className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-medium text-muted mb-1">Registered Student</label>
                  <select
                    {...register('studentId')}
                    className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:border-violet-500"
                  >
                    <option value="">Select a student...</option>
                    {(studentsQuery.data ?? []).map((st) => (
                      <option key={st.studentId} value={st.studentId}>
                        {st.name} ({st.studentId})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {errors.studentId && <p className="text-[11px] text-rose-400">{errors.studentId.message}</p>}

              <div>
                <label className="block text-[11px] font-medium text-muted mb-1">Examination Topic</label>
                <input
                  {...register('topic')}
                  placeholder="Operating Systems, Computer Networks, Algorithms..."
                  className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:border-violet-500"
                />
                {errors.topic && <p className="text-[11px] text-rose-400 mt-1">{errors.topic.message}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-muted mb-1">Question Limit (maxQuestions)</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    {...register('maxQuestions')}
                    className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-muted mb-1">Time Limit (minutes)</label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    {...register('timeLimitMinutes')}
                    className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-muted mb-1">Max Follow-ups</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    {...register('maxFollowups')}
                    className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                  />
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-border bg-elevated/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    Approved Question Bank ({selectedBankIds.length} selected · {filteredApprovedItems.length} available)
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                    <input type="checkbox" {...register('randomizeFromBank')} className="rounded border-border" />
                    <Shuffle className="w-3 h-3 text-cyan-300" />
                    Randomize order
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedDocFilter}
                    onChange={(e) => {
                      setSelectedDocFilter(e.target.value);
                      setSelectedBankIds([]);
                    }}
                    className="flex-1 min-w-[180px] rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] text-ink"
                  >
                    <option value="">All Approved Question Bank Items</option>
                    {(pdfsQuery.data ?? []).map((doc) => (
                      <option key={doc.docId} value={doc.docId}>
                        PDF: {doc.originalFilename} ({doc.docId})
                      </option>
                    ))}
                  </select>

                  {filteredApprovedItems.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const limit = Math.max(1, Number(watchedMaxQuestions) || 5);
                          setSelectedBankIds(filteredApprovedItems.slice(0, limit).map((q) => q.questionId));
                        }}
                        className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 px-2.5 py-1 text-[11px] text-cyan-200"
                      >
                        Select First {Number(watchedMaxQuestions) || 5}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const limit = Math.max(1, Number(watchedMaxQuestions) || 5);
                          const copy = [...filteredApprovedItems];
                          for (let i = copy.length - 1; i > 0; i--) {
                            const j = Math.floor(Math.random() * (i + 1));
                            [copy[i], copy[j]] = [copy[j], copy[i]];
                          }
                          setSelectedBankIds(copy.slice(0, limit).map((q) => q.questionId));
                        }}
                        className="rounded-lg border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 px-2.5 py-1 text-[11px] text-violet-200"
                      >
                        Pick Random {Number(watchedMaxQuestions) || 5}
                      </button>
                      {selectedBankIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedBankIds([])}
                          className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-muted hover:text-ink"
                        >
                          Clear
                        </button>
                      )}
                    </>
                  )}
                </div>

                {filteredApprovedItems.length === 0 ? (
                  <p className="text-[11px] text-muted">
                    No approved questions matched yet. In Question Bank → PDF Sources, click{' '}
                    <strong className="text-ink">Import Questions (No AI)</strong> (or Approve drafts) first.
                  </p>
                ) : (
                  <>
                    {selectedDocFilter && selectedBankIds.length === 0 && (
                      <p className="text-[11px] text-cyan-300">
                        Auto-pool mode: creating the session will pick up to{' '}
                        <strong>{Number(watchedMaxQuestions) || filteredApprovedItems.length}</strong> approved question(s) directly from{' '}
                        <span className="font-mono">{selectedDocFilter}</span>.
                      </p>
                    )}
                    <div className="max-h-40 overflow-y-auto space-y-1.5">
                      {filteredApprovedItems.map((q) => {
                        const checked = selectedBankIds.includes(q.questionId);
                        return (
                          <label
                            key={q.questionId}
                            className="flex items-start gap-2 rounded-lg border border-border/70 bg-surface px-2.5 py-1.5 text-[11px] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedBankIds((prev) =>
                                  checked ? prev.filter((id) => id !== q.questionId) : [...prev, q.questionId]
                                )
                              }
                              className="mt-0.5"
                            />
                            <span className="text-ink">
                              <span className="font-mono text-cyan-300 mr-1">{q.questionId}</span>
                              {q.questionText}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-ink">Questions ({fields.length})</span>
                  <button
                    type="button"
                    onClick={() =>
                      append({ questionText: '', questionType: 'STANDARD', referenceAnswer: '' })
                    }
                    className="inline-flex items-center gap-1 text-xs text-violet-300 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Question
                  </button>
                </div>

                {fields.map((field, index) => (
                  <div key={field.id} className="rounded-xl border border-border bg-elevated/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-muted">Question #{index + 1}</span>
                      <div className="flex items-center gap-2">
                        <select
                          {...register(`questions.${index}.questionType`)}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-ink"
                        >
                          <option value="STANDARD">STANDARD</option>
                          <option value="THEORY">THEORY</option>
                          <option value="CODE">CODE</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => remove(index)}
                          className="text-muted hover:text-rose-400 p-1"
                          aria-label="Remove question"
                          title="Remove custom question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      {...register(`questions.${index}.questionText`)}
                      placeholder="Enter examination prompt..."
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink focus:outline-none focus:border-violet-500"
                    />
                    <input
                      {...register(`questions.${index}.referenceAnswer`)}
                      placeholder="Optional reference answer for sentence-transformers semantic grading..."
                      className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none focus:border-violet-500"
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-border bg-elevated px-4 py-2 text-xs font-medium text-ink hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mutation.isPending}
                  className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white transition-colors"
                >
                  {mutation.isPending ? 'Creating...' : 'Create Session'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
