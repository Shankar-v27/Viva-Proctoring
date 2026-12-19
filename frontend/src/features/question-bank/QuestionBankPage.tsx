import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Cloud,
  Cpu,
  Edit3,
  FileText,
  FileUp,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  approveQuestionBankBulk,
  approveQuestionBankItem,
  archiveQuestionBankItem,
  createQuestionBankItem,
  deleteQuestionBankDraft,
  enrichMissingReferenceAnswers,
  generateQuestionBankItems,
  getQuestionBankAIStatus,
  importQuestionsFromPdf,
  listQuestionBankItems,
  listQuestionBankPdfs,
  updateQuestionBankItem,
  uploadQuestionBankPdf,
} from '@/lib/api/endpoints';
import { extractErrorMessage } from '@/lib/api/client';
import { useToast } from '@/hooks/useToast';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';
import type {
  QuestionBankDocumentResponse,
  QuestionBankItemResponse,
  QuestionDifficulty,
  QuestionGenerationResponse,
  QuestionStatus,
} from '@/types/api';

type TabMode = 'bank' | 'pdfs' | 'generate';

export const QuestionBankPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<TabMode>('bank');
  const [statusFilter, setStatusFilter] = useState<QuestionStatus | 'ALL'>('ALL');
  const [difficultyFilter, setDifficultyFilter] = useState<QuestionDifficulty | 'ALL'>('ALL');
  const [sourceDocFilter, setSourceDocFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual create / edit state
  const [editingItem, setEditingItem] = useState<QuestionBankItemResponse | null>(null);
  const [subject, setSubject] = useState('Operating Systems');
  const [topic, setTopic] = useState('Virtual Memory');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('MEDIUM');
  const [questionFormat, setQuestionFormat] = useState('CONCEPTUAL');
  const [maxMarks, setMaxMarks] = useState(10);
  const [questionText, setQuestionText] = useState('');
  const [expectedAnswer, setExpectedAnswer] = useState('');
  const [evaluationRubric, setEvaluationRubric] = useState('');

  // PDF upload & preview state
  const [pdfSubject, setPdfSubject] = useState('Computer Science');
  const [autoApproveImport, setAutoApproveImport] = useState(true);
  const [selectedDoc, setSelectedDoc] = useState<QuestionBankDocumentResponse | null>(null);

  // AI generation state
  const [genSubject, setGenSubject] = useState('Operating Systems');
  const [genTopic, setGenTopic] = useState('Paging and TLB');
  const [genDifficulty, setGenDifficulty] = useState<QuestionDifficulty>('MEDIUM');
  const [genCount, setGenCount] = useState(3);
  const [genFormat, setGenFormat] = useState('CONCEPTUAL');
  const [genMarks, setGenMarks] = useState(10);
  const [genRubric, setGenRubric] = useState(
    'Award marks for accurate mechanism explanation, trade-offs, and concrete examples.'
  );
  const [genSourceType, setGenSourceType] = useState<'TOPIC' | 'PDF_DOCUMENT' | 'EXISTING_BANK'>('TOPIC');
  const [genDocId, setGenDocId] = useState('');
  const [genMode, setGenMode] = useState<'CLOUD_API' | 'LOCAL_MODEL'>('CLOUD_API');
  const [genModeTouched, setGenModeTouched] = useState(false);
  const [cloudFailureReason, setCloudFailureReason] = useState<string | null>(null);
  const [lastGenResult, setLastGenResult] = useState<QuestionGenerationResponse | null>(null);

  const aiStatusQuery = useQuery({
    queryKey: ['question-bank', 'ai-status'],
    queryFn: getQuestionBankAIStatus,
    refetchInterval: 20000,
  });

  useEffect(() => {
    const status = aiStatusQuery.data;
    if (!status || genModeTouched) return;
    setGenMode(status.cloud.configured ? 'CLOUD_API' : 'LOCAL_MODEL');
  }, [aiStatusQuery.data, genModeTouched]);

  const pdfsQuery = useQuery({
    queryKey: ['question-bank', 'pdfs'],
    queryFn: listQuestionBankPdfs,
  });

  const itemsQuery = useQuery({
    queryKey: ['question-bank', 'items', statusFilter, difficultyFilter, sourceDocFilter, searchQuery],
    queryFn: () =>
      listQuestionBankItems({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        difficulty: difficultyFilter === 'ALL' ? undefined : difficultyFilter,
        sourceDocumentId: sourceDocFilter === 'ALL' ? undefined : sourceDocFilter,
        q: searchQuery.trim() || undefined,
      }),
  });

  const uploadPdfMut = useMutation({
    mutationFn: ({ file, subj }: { file: File; subj?: string }) => uploadQuestionBankPdf(file, subj),
    onSuccess: (doc) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'pdfs'] });
      setSelectedDoc(doc);
      if (doc.status === 'FAILED') {
        pushToast({
          title: 'PDF stored with extraction error',
          description: doc.errorMessage || 'Could not extract readable text',
          variant: 'warning',
        });
      } else {
        setGenDocId(doc.docId);
        setGenSourceType('PDF_DOCUMENT');
        pushToast({
          title: `PDF extracted (${doc.extractionMethod})`,
          description: `${doc.originalFilename} · ${doc.pageCount ?? 0} page(s)`,
          variant: 'success',
        });
      }
    },
    onError: (err) =>
      pushToast({ title: 'PDF upload failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const saveManualMut = useMutation({
    mutationFn: async () => {
      const payload = {
        subject: subject.trim(),
        topic: topic.trim(),
        difficulty,
        questionFormat,
        questionText: questionText.trim(),
        expectedAnswer: expectedAnswer.trim() || undefined,
        maxMarks,
        evaluationRubric: evaluationRubric.trim() || undefined,
      };
      if (editingItem) {
        return updateQuestionBankItem(editingItem.questionId, payload);
      }
      return createQuestionBankItem(payload);
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      pushToast({
        title: editingItem ? `Updated ${saved.questionId}` : `Saved draft ${saved.questionId}`,
        variant: 'success',
      });
      setEditingItem(null);
      setQuestionText('');
      setExpectedAnswer('');
      setEvaluationRubric('');
    },
    onError: (err) =>
      pushToast({ title: 'Could not save question', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const approveMut = useMutation({
    mutationFn: approveQuestionBankItem,
    onSuccess: (item) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'approved'] });
      pushToast({ title: `Approved ${item.questionId}`, variant: 'success' });
    },
    onError: (err) => pushToast({ title: 'Approve failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const approveBulkMut = useMutation({
    mutationFn: () => approveQuestionBankBulk({ approveAllDrafts: true }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'approved'] });
      pushToast({
        title: `Approved ${res.approvedCount} draft question(s)`,
        description: 'Ready to assign in Viva Sessions.',
        variant: 'success',
      });
    },
    onError: (err) => pushToast({ title: 'Bulk approve failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const enrichMut = useMutation({
    mutationFn: (opts?: { questionIds?: string[]; sourceDocumentId?: string; batchSize?: number }) =>
      enrichMissingReferenceAnswers(opts),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'approved'] });
      pushToast({
        title: `Generated ${res.enrichedCount} reference answer(s) via ${res.provider || res.selectedPath}`,
        description:
          res.remainingMissingCount > 0
            ? `${res.remainingMissingCount} question(s) still missing ref answers — click again for next batch.`
            : 'All matching questions now have reference answers for evaluation.',
        variant: 'success',
      });
    },
    onError: (err) =>
      pushToast({ title: 'Reference answer generation failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const importPdfMut = useMutation({
    mutationFn: (doc: QuestionBankDocumentResponse) =>
      importQuestionsFromPdf(doc.docId, {
        subject: doc.subject || pdfSubject.trim() || 'General',
        autoApprove: autoApproveImport,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'approved'] });
      pushToast({
        title: `Imported ${res.importedCount} question(s) from PDF (No AI)`,
        description: `Detected ${res.detectedCount}${res.skippedDuplicates > 0 ? ` · ${res.skippedDuplicates} duplicate(s) skipped` : ''}${res.autoApproved ? ' · Auto-approved for sessions' : ' · Saved as DRAFT'}`,
        variant: 'success',
      });
      setTab('bank');
    },
    onError: (err) =>
      pushToast({ title: 'Direct PDF import failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const archiveMut = useMutation({
    mutationFn: archiveQuestionBankItem,
    onSuccess: (item) => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      pushToast({ title: `Archived ${item.questionId}`, variant: 'info' });
    },
    onError: (err) => pushToast({ title: 'Archive failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const deleteMut = useMutation({
    mutationFn: deleteQuestionBankDraft,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      pushToast({ title: 'Draft question deleted', variant: 'info' });
    },
    onError: (err) => pushToast({ title: 'Delete failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const generateMut = useMutation({
    mutationFn: (modeOverride?: 'CLOUD_API' | 'LOCAL_MODEL') => {
      const effectiveMode = modeOverride ?? genMode;
      setCloudFailureReason(null);
      return generateQuestionBankItems({
        subject: genSubject.trim(),
        topic: genTopic.trim(),
        difficulty: genDifficulty,
        count: genCount,
        questionFormat: genFormat,
        marksPerQuestion: genMarks,
        evaluationRubric: genRubric.trim() || undefined,
        sourceType: genSourceType,
        sourceDocumentId: genSourceType === 'PDF_DOCUMENT' ? genDocId : undefined,
        executionMode: effectiveMode,
      });
    },
    onSuccess: (res) => {
      setLastGenResult(res);
      setCloudFailureReason(null);
      queryClient.invalidateQueries({ queryKey: ['question-bank', 'items'] });
      pushToast({
        title: `Generated ${res.questions.length} DRAFT question(s)`,
        description: `Route: ${res.selectedPath} (${res.model || res.provider || 'local'})`,
        variant: 'success',
      });
    },
    onError: (err, modeOverride) => {
      const parsed = extractErrorMessage(err);
      const triedMode = modeOverride ?? genMode;
      if (triedMode === 'CLOUD_API') {
        setCloudFailureReason(parsed.message);
      }
      pushToast({ title: 'Generation failed', description: parsed.message, variant: 'error' });
    },
  });

  const pdfs = pdfsQuery.data ?? [];
  const extractedPdfs = useMemo(
    () => pdfs.filter((d) => d.status === 'EXTRACTED' || d.status === 'OCR_EXTRACTED'),
    [pdfs]
  );
  const items = itemsQuery.data ?? [];
  const aiStatus = aiStatusQuery.data;

  const startEdit = (item: QuestionBankItemResponse) => {
    setEditingItem(item);
    setSubject(item.subject);
    setTopic(item.topic);
    setDifficulty(item.difficulty);
    setQuestionFormat(item.questionFormat);
    setMaxMarks(item.maxMarks);
    setQuestionText(item.questionText);
    setExpectedAnswer(item.expectedAnswer ?? '');
    setEvaluationRubric(item.evaluationRubric || '');
    setTab('bank');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Question Bank & AI Generator</h1>
          <p className="text-xs text-muted mt-1">
            Create manual questions, extract text/OCR from local PDFs, and generate draft questions via Groq Cloud API or local AI libraries.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-border bg-surface p-1">
          {(
            [
              { id: 'bank', label: `Questions (${items.length})`, icon: BookOpen },
              { id: 'pdfs', label: `PDF Sources (${pdfs.length})`, icon: FileText },
              { id: 'generate', label: 'AI Question Generator', icon: Sparkles },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === t.id ? 'bg-violet-600 text-white' : 'text-muted hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Provider availability banner */}
      <div className="grid sm:grid-cols-2 gap-3">
        <Panel className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cloud className="w-4 h-4 text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink">
                CLOUD_API (Question Generation Only)
              </p>
              <p className="text-[11px] text-muted truncate">
                {aiStatus?.cloud.configured
                  ? `${aiStatus.cloud.provider} · ${aiStatus.cloud.model}`
                  : aiStatus?.cloud.reason || 'Checking cloud provider configuration...'}
              </p>
            </div>
          </div>
          <Badge variant={aiStatus?.cloud.configured ? 'emerald' : 'amber'}>
            {aiStatus?.cloud.configured ? 'Configured' : 'Unavailable'}
          </Badge>
        </Panel>

        <Panel className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-4 h-4 text-violet-300 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink">LOCAL_MODEL (Local AI Libraries)</p>
              <p className="text-[11px] text-muted truncate">
                PyMuPDF · RapidOCR · MiniLM · Deterministic Offline QGen Ready
              </p>
            </div>
          </div>
          <Badge variant="emerald">Ready</Badge>
        </Panel>
      </div>

      {tab === 'bank' && (
        <div className="grid lg:grid-cols-3 gap-6">
          <Panel className="lg:col-span-1 p-5 space-y-3">
            <SectionHeader
              title={editingItem ? `Edit ${editingItem.questionId}` : 'Create Manual Question'}
              subtitle="Saved as DRAFT until approved"
              action={
                editingItem ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItem(null);
                      setQuestionText('');
                      setExpectedAnswer('');
                      setEvaluationRubric('');
                    }}
                    className="text-xs text-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                ) : undefined
              }
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveManualMut.mutate();
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                />
                <input
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Topic"
                  className="rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                  className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-xs text-ink"
                >
                  <option value="EASY">EASY</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HARD">HARD</option>
                </select>
                <select
                  value={questionFormat}
                  onChange={(e) => setQuestionFormat(e.target.value)}
                  className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-xs text-ink"
                >
                  <option value="CONCEPTUAL">CONCEPTUAL</option>
                  <option value="SCENARIO">SCENARIO</option>
                  <option value="CODE">CODE</option>
                  <option value="SHORT_ANSWER">SHORT_ANSWER</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={0.5}
                  value={maxMarks}
                  onChange={(e) => setMaxMarks(Number(e.target.value))}
                  className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-xs text-ink"
                  title="Max Marks"
                />
              </div>
              <textarea
                required
                rows={3}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Viva question prompt..."
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
              <textarea
                rows={3}
                value={expectedAnswer}
                onChange={(e) => setExpectedAnswer(e.target.value)}
                placeholder="Expected reference answer (optional — if blank, AI evaluates from question context)..."
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
              <textarea
                rows={2}
                value={evaluationRubric}
                onChange={(e) => setEvaluationRubric(e.target.value)}
                placeholder="Evaluation rubric criteria (optional)..."
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
              <button
                type="submit"
                disabled={saveManualMut.isPending}
                className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold py-2.5 flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {editingItem ? 'Update Question' : 'Add to Question Bank'}
              </button>
            </form>
          </Panel>

          <Panel className="lg:col-span-2 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'DRAFT', 'APPROVED', 'ARCHIVED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      statusFilter === st ? 'bg-violet-500/20 text-ink border border-violet-400/40' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {st}
                  </button>
                ))}
                <select
                  value={difficultyFilter}
                  onChange={(e) => setDifficultyFilter(e.target.value as QuestionDifficulty | 'ALL')}
                  className="rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs text-ink ml-1"
                >
                  <option value="ALL">All Difficulties</option>
                  <option value="EASY">EASY</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HARD">HARD</option>
                </select>
                {pdfs.length > 0 && (
                  <select
                    value={sourceDocFilter}
                    onChange={(e) => setSourceDocFilter(e.target.value)}
                    className="rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs text-ink max-w-[180px]"
                  >
                    <option value="ALL">All Sources / PDFs</option>
                    {pdfs.map((d) => (
                      <option key={d.docId} value={d.docId}>
                        {d.originalFilename}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {aiStatus?.cloud.configured &&
                  items.some((i) => i.status !== 'ARCHIVED' && !i.expectedAnswer) && (
                    <button
                      type="button"
                      disabled={enrichMut.isPending}
                      onClick={() =>
                        enrichMut.mutate({
                          sourceDocumentId: sourceDocFilter === 'ALL' ? undefined : sourceDocFilter,
                          batchSize: 10,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-medium text-white shrink-0"
                      title="Use Groq Cloud API (batches of 10) to generate expected reference answers & rubrics for imported questions"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {enrichMut.isPending
                        ? 'Generating Ref Answers...'
                        : `Generate Missing Ref Answers (Groq)`}
                    </button>
                  )}
                {items.some((i) => i.status === 'DRAFT') && (
                  <button
                    type="button"
                    disabled={approveBulkMut.isPending}
                    onClick={() => approveBulkMut.mutate()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-medium text-white shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {approveBulkMut.isPending ? 'Approving...' : 'Approve All Drafts'}
                  </button>
                )}
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search questions..."
                    className="w-full rounded-lg border border-border bg-elevated pl-8 pr-3 py-1.5 text-xs text-ink"
                  />
                </div>
              </div>
            </div>

            {items.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="w-6 h-6" />}
                title="No questions found"
                description="Create questions manually or generate them from a topic or uploaded PDF."
              />
            ) : (
              <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
                {items.map((item) => (
                  <div
                    key={item.questionId}
                    className="rounded-xl border border-border bg-elevated/60 p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-cyan-300">{item.questionId}</span>
                        <Badge
                          variant={
                            item.status === 'APPROVED' ? 'emerald' : item.status === 'ARCHIVED' ? 'default' : 'amber'
                          }
                        >
                          {item.status}
                        </Badge>
                        <Badge variant="violet">{item.difficulty}</Badge>
                        <Badge variant="default">{item.maxMarks} marks</Badge>
                        {item.generationPath && <Badge variant="cyan">{item.generationPath}</Badge>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {item.status !== 'ARCHIVED' && (
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="rounded-lg border border-border bg-surface hover:bg-subtle px-2 py-1 text-[11px] text-ink inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                        )}
                        {(item.status === 'DRAFT' || item.status === 'ARCHIVED') && (
                          <button
                            type="button"
                            onClick={() => deleteMut.mutate(item.questionId)}
                            title="Delete question"
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[11px] text-rose-200 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                        {item.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => approveMut.mutate(item.questionId)}
                            className="rounded-lg bg-emerald-600/80 hover:bg-emerald-600 px-2.5 py-1 text-[11px] text-white inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                        )}
                        {item.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => archiveMut.mutate(item.questionId)}
                            className="rounded-lg border border-border bg-surface hover:bg-subtle px-2 py-1 text-[11px] text-muted hover:text-ink inline-flex items-center gap-1"
                          >
                            <Archive className="w-3 h-3" /> Archive
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-muted">
                      {item.subject} · {item.topic} · {item.sourceType}
                      {item.sourceDocumentId ? ` (${item.sourceDocumentId})` : ''}
                    </p>
                    <p className="text-sm font-medium text-ink">{item.questionText}</p>
                    {item.expectedAnswer ? (
                      <p className="text-muted">
                        <span className="text-ink font-medium">Expected:</span> {item.expectedAnswer}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-muted italic">
                          No reference answer set — answer evaluation will use question context.
                        </p>
                        {aiStatus?.cloud.configured && item.status !== 'ARCHIVED' && (
                          <button
                            type="button"
                            disabled={enrichMut.isPending}
                            onClick={() => enrichMut.mutate({ questionIds: [item.questionId], batchSize: 1 })}
                            className="rounded-md border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-2 py-0.5 text-[10px] font-medium text-cyan-200"
                          >
                            Gen Ref Answer (Groq)
                          </button>
                        )}
                      </div>
                    )}
                    {item.evaluationRubric && (
                      <p className="text-[11px] text-muted">
                        <span className="text-ink font-medium">Rubric:</span> {item.evaluationRubric}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'pdfs' && (
        <div className="grid lg:grid-cols-3 gap-6">
          <Panel className="lg:col-span-1 p-5 space-y-4">
            <SectionHeader title="Upload Question-Bank PDF" subtitle="Stored locally; text extracted via PyMuPDF / RapidOCR" />
            <div className="space-y-3">
              <input
                value={pdfSubject}
                onChange={(e) => setPdfSubject(e.target.value)}
                placeholder="Subject label (e.g. Operating Systems)"
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    uploadPdfMut.mutate({ file, subj: pdfSubject.trim() || undefined });
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                disabled={uploadPdfMut.isPending}
                className="w-full rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-xs font-semibold py-2.5 flex items-center justify-center gap-2"
              >
                <FileUp className="w-4 h-4" />
                {uploadPdfMut.isPending ? 'Extracting PDF locally...' : 'Select & Upload PDF'}
              </button>
              <p className="text-[11px] text-muted">
                PDFs are validated by magic bytes, stored locally, never executed, and reused across future generations. Scanned PDFs automatically run local OCR.
              </p>
              <label className="flex items-center gap-2 text-xs text-ink pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApproveImport}
                  onChange={(e) => setAutoApproveImport(e.target.checked)}
                  className="rounded border-border"
                />
                Auto-approve directly imported PDF questions
              </label>
            </div>
          </Panel>

          <Panel className="lg:col-span-2 p-5 space-y-4">
            <SectionHeader title={`Uploaded PDFs (${pdfs.length})`} subtitle="Select a PDF to inspect extracted content or generate questions" />
            {pdfs.length === 0 ? (
              <EmptyState
                icon={<FileText className="w-6 h-6" />}
                title="No PDFs uploaded yet"
                description="Upload a syllabus, notes, or question-bank PDF to extract text locally."
              />
            ) : (
              <div className="space-y-2.5">
                {pdfs.map((doc) => (
                  <div
                    key={doc.docId}
                    className={`rounded-xl border p-3.5 text-xs transition-colors ${
                      selectedDoc?.docId === doc.docId
                        ? 'border-cyan-400/50 bg-cyan-500/10'
                        : 'border-border bg-elevated/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">{doc.originalFilename}</p>
                        <p className="text-[11px] text-muted font-mono">
                          {doc.docId} · {doc.pageCount ?? 0} pages · {doc.charCount ?? 0} chars · {doc.extractionMethod}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            doc.status === 'FAILED' ? 'rose' : doc.scannedPdf ? 'cyan' : 'emerald'
                          }
                        >
                          {doc.status}
                        </Badge>
                        <button
                          type="button"
                          onClick={() => setSelectedDoc(doc)}
                          className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-ink"
                        >
                          Preview
                        </button>
                        {(doc.status === 'EXTRACTED' || doc.status === 'OCR_EXTRACTED') && (
                          <>
                            <button
                              type="button"
                              disabled={importPdfMut.isPending}
                              onClick={() => importPdfMut.mutate(doc)}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-white"
                              title="Parse existing questions directly from PDF text without external API"
                            >
                              {importPdfMut.isPending ? 'Importing...' : 'Import Questions (No AI)'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setGenSourceType('PDF_DOCUMENT');
                                setGenDocId(doc.docId);
                                if (doc.subject) setGenSubject(doc.subject);
                                setTab('generate');
                              }}
                              className="rounded-lg bg-violet-600 hover:bg-violet-500 px-2.5 py-1 text-[11px] text-white"
                            >
                              Use for AI Generation
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {doc.errorMessage && (
                      <p className="text-[11px] text-rose-300 mt-1.5">{doc.errorMessage}</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {selectedDoc && (
              <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-ink">
                    Extracted Text Preview — {selectedDoc.originalFilename}
                  </p>
                  <span className="text-[11px] text-muted">SHA-256: {selectedDoc.sha256.slice(0, 16)}...</span>
                </div>
                <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap text-[11px] text-muted font-mono bg-elevated p-3 rounded-lg">
                  {selectedDoc.extractedText || selectedDoc.errorMessage || 'No text extracted.'}
                </pre>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'generate' && (
        <div className="grid lg:grid-cols-3 gap-6">
          <Panel className="lg:col-span-1 p-5 space-y-3">
            <SectionHeader title="AI Question Generation" subtitle="Routed through Go AI Router (:8082)" />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                generateMut.mutate(undefined);
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-xs text-muted block mb-1">Source Material</label>
                <select
                  value={genSourceType}
                  onChange={(e) => setGenSourceType(e.target.value as 'TOPIC' | 'PDF_DOCUMENT' | 'EXISTING_BANK')}
                  className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                >
                  <option value="TOPIC">Manual Topic Input</option>
                  <option value="PDF_DOCUMENT">Uploaded PDF ({extractedPdfs.length} ready)</option>
                  <option value="EXISTING_BANK">Existing Question Bank</option>
                </select>
              </div>

              {genSourceType === 'PDF_DOCUMENT' && (
                <div>
                  <label className="text-xs text-muted block mb-1">Select Extracted PDF</label>
                  <select
                    required
                    value={genDocId}
                    onChange={(e) => setGenDocId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                  >
                    <option value="">Select PDF...</option>
                    {extractedPdfs.map((d) => (
                      <option key={d.docId} value={d.docId}>
                        {d.originalFilename} ({d.docId})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={genSubject}
                  onChange={(e) => setGenSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                />
                <input
                  required
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  placeholder="Topic"
                  className="rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={genDifficulty}
                  onChange={(e) => setGenDifficulty(e.target.value as QuestionDifficulty)}
                  className="rounded-lg border border-border bg-elevated px-2 py-2 text-xs text-ink"
                >
                  <option value="EASY">EASY</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HARD">HARD</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="rounded-lg border border-border bg-elevated px-2 py-2 text-xs text-ink"
                  title="Question count"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={genMarks}
                  onChange={(e) => setGenMarks(Number(e.target.value))}
                  className="rounded-lg border border-border bg-elevated px-2 py-2 text-xs text-ink"
                  title="Marks per question"
                />
              </div>

              <select
                value={genFormat}
                onChange={(e) => setGenFormat(e.target.value)}
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              >
                <option value="CONCEPTUAL">CONCEPTUAL</option>
                <option value="SCENARIO">SCENARIO</option>
                <option value="CODE">CODE</option>
                <option value="SHORT_ANSWER">SHORT_ANSWER</option>
              </select>

              <textarea
                rows={2}
                value={genRubric}
                onChange={(e) => setGenRubric(e.target.value)}
                placeholder="Evaluation rubric guidance..."
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
              />

              <div className="space-y-1.5">
                <label className="text-xs text-muted block">AI Execution Path</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setGenModeTouched(true);
                      setGenMode('LOCAL_MODEL');
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium text-left ${
                      genMode === 'LOCAL_MODEL'
                        ? 'border-violet-400/60 bg-violet-500/15 text-ink'
                        : 'border-border bg-elevated text-muted'
                    }`}
                  >
                    <Cpu className="w-3.5 h-3.5 inline mr-1 text-violet-300" />
                    LOCAL_MODEL
                    <span className="block text-[10px] text-muted mt-0.5">
                      Local AI Libraries (Offline Ready)
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGenModeTouched(true);
                      setGenMode('CLOUD_API');
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium text-left ${
                      genMode === 'CLOUD_API'
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-ink'
                        : 'border-border bg-elevated text-muted'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5 inline mr-1 text-cyan-300" />
                    CLOUD_API
                    <span className="block text-[10px] text-muted mt-0.5">
                      {aiStatus?.cloud.configured ? aiStatus.cloud.provider : 'Not Configured'}
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={generateMut.isPending}
                className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-semibold py-2.5 flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                {generateMut.isPending ? `Generating via ${genMode}...` : `Generate Questions (${genMode})`}
              </button>
            </form>
          </Panel>

          <Panel className="lg:col-span-2 p-5 space-y-4">
            <SectionHeader
              title="Generation Output & Routing Provenance"
              subtitle="Generated questions are stored as DRAFT for teacher review and approval"
            />

            {cloudFailureReason && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2.5 text-xs">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-amber-200">CLOUD_API unavailable or rejected</p>
                    <p className="text-muted mt-0.5">{cloudFailureReason}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setGenMode('LOCAL_MODEL');
                    generateMut.mutate('LOCAL_MODEL');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry with LOCAL_MODEL (Local Offline Extractor)
                </button>
              </div>
            )}

            {!lastGenResult ? (
              <EmptyState
                icon={<Sparkles className="w-6 h-6" />}
                title="No generation run yet"
                description="Choose a topic or extracted PDF, pick CLOUD_API or LOCAL_MODEL, and click Generate."
              />
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-border bg-elevated/70 p-3.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={lastGenResult.selectedPath === 'CLOUD_API' ? 'cyan' : 'violet'}>
                      Route: {lastGenResult.selectedPath}
                    </Badge>
                    {lastGenResult.provider && <Badge variant="emerald">{lastGenResult.provider}</Badge>}
                    {lastGenResult.model && <Badge variant="default">Model: {lastGenResult.model}</Badge>}
                    <span className="text-muted font-mono">
                      Routing: {lastGenResult.routingLatencyMs ?? 0}ms · Inference: {lastGenResult.aiInferenceLatencyMs ?? 0}ms
                    </span>
                  </div>
                  <p className="text-muted">{lastGenResult.reasoning}</p>
                </div>

                <div className="space-y-2.5">
                  {lastGenResult.questions.map((q) => (
                    <div key={q.questionId} className="rounded-xl border border-border bg-elevated/50 p-3.5 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-cyan-300">{q.questionId}</span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="amber">{q.status}</Badge>
                          <button
                            type="button"
                            onClick={() => approveMut.mutate(q.questionId)}
                            className="rounded-lg bg-emerald-600/80 hover:bg-emerald-600 px-2.5 py-1 text-[11px] text-white"
                          >
                            Approve
                          </button>
                        </div>
                      </div>
                      <p className="font-medium text-ink">{q.questionText}</p>
                      {q.expectedAnswer && <p className="text-muted">Expected: {q.expectedAnswer}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
};
