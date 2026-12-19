import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Brain,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Flag,
  HelpCircle,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Route,
  Send,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { econovaApi } from '../services/api.ts';
import type {
  MockTest,
  OperationalDecisionResult,
  OperationalDecisionType,
  PracticeQuestionType,
  PublicMockTestQuestion,
  ReasoningCategory,
  ReasoningDashboardStats,
  ReasoningDifficulty,
  SolvedQuestionRecord,
  StructuredSolution,
  TestAttempt,
  VoiceLanguage,
} from '../types/econova.ts';

type IntelTab = 'solver' | 'math-lab' | 'decisions' | 'mock-tests' | 'dashboard';

const LANG_OPTIONS: { code: VoiceLanguage; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
];

const CATEGORY_HINTS: { value: '' | ReasoningCategory; label: string }[] = [
  { value: '', label: 'Auto-detect' },
  { value: 'arithmetic', label: 'Arithmetic' },
  { value: 'percentage-ratio', label: 'Percentages & Ratios' },
  { value: 'average-finance', label: 'Averages, Profit & Interest' },
  { value: 'time-work-speed', label: 'Time, Work & Speed' },
  { value: 'geometry-statistics', label: 'Geometry & Statistics' },
  { value: 'probability', label: 'Probability' },
  { value: 'number-series', label: 'Number Series & Patterns' },
  { value: 'logical-reasoning', label: 'Logical Reasoning / Syllogisms' },
  { value: 'puzzle-riddle', label: 'Puzzles, Riddles & Sudoku' },
  { value: 'coding-logic', label: 'Coding & Debugging' },
];

type CalcMode =
  | 'arithmetic'
  | 'percentage'
  | 'fraction'
  | 'ratio'
  | 'average'
  | 'profit-loss'
  | 'interest'
  | 'time-work'
  | 'speed-distance-time'
  | 'geometry'
  | 'statistics'
  | 'probability'
  | 'series';

export const IntelligenceCenterPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<IntelTab>('solver');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Solver state
  const [question, setQuestion] = useState('');
  const [language, setLanguage] = useState<VoiceLanguage>('en');
  const [categoryHint, setCategoryHint] = useState<'' | ReasoningCategory>('');
  const [explanationStyle, setExplanationStyle] = useState<'detailed' | 'concise'>('detailed');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [solving, setSolving] = useState(false);
  const [currentSolution, setCurrentSolution] = useState<StructuredSolution | null>(null);
  const [currentRecord, setCurrentRecord] = useState<SolvedQuestionRecord | null>(null);
  const [followUpText, setFollowUpText] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Deterministic Math Lab state
  const [calcMode, setCalcMode] = useState<CalcMode>('arithmetic');
  const [calcParams, setCalcParams] = useState<Record<string, string>>({
    expression: '(120 + 45) * 3 - 15% * 200',
    operation: 'percent-of',
    a: '15',
    b: '240',
    c: '0',
    n1: '3',
    d1: '4',
    n2: '5',
    d2: '6',
    op: '+',
    total: '1000',
    ratio: '2:3:5',
    values: '2, 6, 12, 20, 30',
    costPrice: '800',
    sellingPrice: '960',
    interestType: 'compound',
    principal: '10000',
    rate: '8',
    time: '2',
    compoundsPerYear: '1',
    daysA: '12',
    daysB: '18',
    solveFor: 'speed',
    distance: '180',
    speed: '60',
    shape: 'circle',
    probMode: 'simple',
    favorable: '3',
    n: '10',
    r: '3',
  });
  const [calcLoading, setCalcLoading] = useState(false);

  // Operational decisions state
  const [decisionType, setDecisionType] = useState<OperationalDecisionType>('slot-availability');
  const [decisionDate, setDecisionDate] = useState(new Date().toISOString().slice(0, 10));
  const [complaintSample, setComplaintSample] = useState('');
  const [decisionResult, setDecisionResult] = useState<OperationalDecisionResult | null>(null);
  const [complaintClass, setComplaintClass] = useState<{ category: string; priority: string; summary: string } | null>(null);
  const [decisionLoading, setDecisionLoading] = useState(false);

  // Mock tests state
  const [genSubject, setGenSubject] = useState('Quantitative Aptitude');
  const [genTopic, setGenTopic] = useState('Percentages, Profit & Loss');
  const [genDifficulty, setGenDifficulty] = useState<ReasoningDifficulty>('Intermediate');
  const [genCount, setGenCount] = useState(5);
  const [genDuration, setGenDuration] = useState(10);
  const [genTypes, setGenTypes] = useState<PracticeQuestionType[]>(['mcq', 'true-false']);
  const [generatingTest, setGeneratingTest] = useState(false);
  const [testsList, setTestsList] = useState<MockTest[]>([]);
  const [activeTest, setActiveTest] = useState<MockTest | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<PublicMockTestQuestion[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [reviewFlags, setReviewFlags] = useState<Record<string, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [startedAtMs, setStartedAtMs] = useState(0);
  const [submittingTest, setSubmittingTest] = useState(false);
  const [lastAttempt, setLastAttempt] = useState<TestAttempt | null>(null);

  // Dashboard state
  const [dashboard, setDashboard] = useState<ReasoningDashboardStats | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 3500);
  };

  const loadDashboard = async () => {
    setLoadingDash(true);
    try {
      const res = await econovaApi.intelligence.dashboard();
      setDashboard(res.dashboard);
      setGeminiConfigured(res.geminiConfigured);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load dashboard.');
    } finally {
      setLoadingDash(false);
    }
  };

  const loadTests = async () => {
    try {
      const res = await econovaApi.intelligence.listMockTests();
      setTestsList(res.tests);
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    void loadDashboard();
    void loadTests();
  }, []);

  // Countdown timer for active mock test (auto-submits when time expires)
  useEffect(() => {
    if (!activeTest || lastAttempt || submittingTest) return;
    if (secondsLeft <= 0 && startedAtMs > 0) {
      void handleSubmitTest();
      return;
    }
    const id = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [activeTest, lastAttempt, secondsLeft, startedAtMs, submittingTest]);

  const handleImageSelect = (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageDataUrl(reader.result);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setError('Voice dictation is not supported in this browser. Type your question instead.');
      return;
    }
    const rec = new SR();
    const langMap: Record<VoiceLanguage, string> = {
      en: 'en-IN',
      te: 'te-IN',
      hi: 'hi-IN',
      ta: 'ta-IN',
      kn: 'kn-IN',
    };
    rec.lang = langMap[language] ?? 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript ?? '';
      if (txt) setQuestion((prev) => (prev ? `${prev} ${txt}` : txt));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSolve = async (followUp?: string) => {
    setError(null);
    setSolving(true);
    try {
      const payloadQuestion = followUp ? followUp : question;
      const context = followUp && currentSolution
        ? `Q: ${currentSolution.question}\nA: ${currentSolution.finalAnswer}\nMethod: ${currentSolution.method}`
        : undefined;
      const res = await econovaApi.intelligence.solve({
        question: payloadQuestion,
        language,
        explanationStyle,
        categoryHint: categoryHint || undefined,
        followUpContext: context,
        imageDataUrl: !followUp && imageDataUrl ? imageDataUrl : undefined,
      });
      setCurrentSolution(res.solution);
      setCurrentRecord(res.record);
      setFollowUpText('');
      void loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to solve question.');
    } finally {
      setSolving(false);
    }
  };

  const handleCalcSolve = async () => {
    setError(null);
    setCalcLoading(true);
    try {
      const res = await econovaApi.intelligence.solveDeterministic(calcMode, calcParams);
      setCurrentSolution(res.solution);
      setCurrentRecord(res.record);
      flashNotice('Verified deterministically (zero eval).');
      void loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid calculation input.');
    } finally {
      setCalcLoading(false);
    }
  };

  const handleRunDecision = async () => {
    setError(null);
    setDecisionLoading(true);
    try {
      const res = await econovaApi.intelligence.runDecision({
        type: decisionType,
        pickupDate: decisionDate,
        complaintText: decisionType === 'complaint-analysis' ? complaintSample : undefined,
      });
      setDecisionResult(res.decision);
      setComplaintClass(res.complaintClassification ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze live EcoNova data.');
    } finally {
      setDecisionLoading(false);
    }
  };

  const handleGenerateTest = async () => {
    setError(null);
    setGeneratingTest(true);
    setLastAttempt(null);
    try {
      const res = await econovaApi.intelligence.generateQuestions({
        subject: genSubject,
        topic: genTopic,
        difficulty: genDifficulty,
        types: genTypes.length > 0 ? genTypes : ['mcq'],
        count: genCount,
        durationMinutes: genDuration,
        language,
      });
      setActiveTest(res.test);
      setActiveQuestions(res.questions);
      setActiveIdx(0);
      setAnswers({});
      setReviewFlags({});
      setSecondsLeft(res.test.durationMinutes * 60);
      setStartedAtMs(Date.now());
      void loadTests();
      flashNotice(`Generated ${res.questions.length} original questions.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate questions.');
    } finally {
      setGeneratingTest(false);
    }
  };

  const handleStartSavedTest = async (testId: string) => {
    setError(null);
    setLastAttempt(null);
    try {
      const res = await econovaApi.intelligence.getMockTest(testId);
      setActiveTest(res.test);
      setActiveQuestions(res.questions);
      setActiveIdx(0);
      setAnswers({});
      setReviewFlags({});
      setSecondsLeft(res.test.durationMinutes * 60);
      setStartedAtMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load mock test.');
    }
  };

  const handleSubmitTest = async () => {
    if (!activeTest) return;
    setSubmittingTest(true);
    setError(null);
    try {
      const elapsed = Math.max(1, Math.round((Date.now() - startedAtMs) / 1000));
      const payload = activeQuestions.map((q) => ({
        questionId: q.id,
        answer: answers[q.id] ?? '',
        markedForReview: Boolean(reviewFlags[q.id]),
      }));
      const res = await econovaApi.intelligence.submitMockTest(activeTest.id, payload, elapsed);
      setLastAttempt(res.attempt);
      void loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to score test.');
    } finally {
      setSubmittingTest(false);
    }
  };

  const handleCopySolution = () => {
    if (!currentSolution) return;
    const text = [
      `Question: ${currentSolution.question}`,
      `Category: ${currentSolution.category}`,
      `Given: ${currentSolution.given.join('; ')}`,
      `Required: ${currentSolution.required}`,
      `Method: ${currentSolution.method}`,
      `Steps:\n${currentSolution.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`,
      `Final Answer: ${currentSolution.finalAnswer}`,
      `Verification: ${currentSolution.verification}`,
      `Learning Tip: ${currentSolution.learningTip}`,
    ].join('\n');
    void navigator.clipboard.writeText(text);
    flashNotice('Solution copied to clipboard.');
  };

  const handleDownloadSolution = () => {
    if (!currentSolution) return;
    const text = [
      'EcoNova AI Intelligence Center — Structured Solution',
      `Engine: ${currentSolution.engine} (${currentSolution.model ?? ''})`,
      '',
      `1. Question: ${currentSolution.question}`,
      `2. Category: ${currentSolution.category}`,
      `3. Given Information:\n${currentSolution.given.map((g) => `   - ${g}`).join('\n')}`,
      `4. Required to Find: ${currentSolution.required}`,
      `5. Formula / Logical Method: ${currentSolution.method}`,
      `6. Step-by-Step Working:\n${currentSolution.steps.map((s, i) => `   ${i + 1}. ${s}`).join('\n')}`,
      `7. Final Answer: ${currentSolution.finalAnswer}`,
      `8. Verification Check: ${currentSolution.verification}`,
      `9. Learning Tip: ${currentSolution.learningTip}`,
      currentSolution.ambiguityNote ? `\nAmbiguity Note: ${currentSolution.ambiguityNote}` : '',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'econova-solution.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleBookmark = async () => {
    if (!currentRecord) return;
    try {
      const res = await econovaApi.intelligence.toggleSave(currentRecord.id);
      setCurrentRecord(res.record);
      flashNotice(res.record.saved ? 'Saved to bookmarks.' : 'Removed from bookmarks.');
      void loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update bookmark.');
    }
  };

  const handleReportIssue = async () => {
    if (!reportReason.trim()) return;
    try {
      await econovaApi.intelligence.submitFeedback({
        solvedQuestionId: currentRecord?.id,
        questionText: currentSolution?.question ?? question,
        reportedIssue: reportReason,
      });
      setReportOpen(false);
      setReportReason('');
      flashNotice('Issue reported for admin review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    }
  };

  const renderSolutionCard = (sol: StructuredSolution) => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#1B4332]/10 text-[#1B4332] dark:bg-emerald-900/40 dark:text-emerald-300 uppercase tracking-wide">
              {sol.category}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
              {sol.engine === 'deterministic' ? 'Deterministic Engine (Verified)' : 'Gemini AI Reasoning'}
            </span>
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">{sol.question}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handleCopySolution}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            title="Copy solution"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            onClick={handleDownloadSolution}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            title="Download solution"
          >
            <Download className="w-4 h-4" />
          </button>
          {currentRecord && (
            <button
              onClick={handleToggleBookmark}
              className={`p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 ${
                currentRecord.saved ? 'text-[#D97706]' : 'text-slate-600 dark:text-slate-300'
              }`}
              title={currentRecord.saved ? 'Remove bookmark' : 'Save bookmark'}
            >
              {currentRecord.saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
            </button>
          )}
          <button
            onClick={() => setReportOpen((v) => !v)}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950 text-slate-600 dark:text-slate-300"
            title="Report answer issue"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>
      </div>

      {sol.ambiguityNote && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-sm text-amber-900 dark:text-amber-200 flex gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>Ambiguity Notice:</strong> {sol.ambiguityNote}
            {sol.alternativeAnswer && <div className="mt-1 text-xs">Alternative valid result: <strong>{sol.alternativeAnswer}</strong></div>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">3. Given Information</div>
          <ul className="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-200">
            {sol.given.map((g, i) => <li key={i}>{g}</li>)}
          </ul>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">4. Required to Find</div>
          <p className="text-slate-700 dark:text-slate-200">{sol.required}</p>
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mt-3 mb-1">5. Method / Formula</div>
          <p className="font-medium text-[#1B4332] dark:text-emerald-300">{sol.method}</p>
        </div>
      </div>

      <div>
        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">6. Step-by-Step Working</div>
        <ol className="space-y-2">
          {sol.steps.map((s, i) => (
            <li key={i} className="flex gap-3 text-sm text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/40 rounded-lg px-3.5 py-2.5">
              <span className="w-6 h-6 rounded-full bg-[#2D6A4F] text-white text-xs font-bold flex items-center justify-center shrink-0">
                {i + 1}
              </span>
              <span className="leading-relaxed">{s}</span>
            </li>
          ))}
        </ol>
      </div>

      {sol.codeBlock && (
        <div className="rounded-xl bg-slate-950 text-slate-100 p-4 space-y-2 overflow-x-auto">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="uppercase font-semibold">{sol.codeBlock.language} (Analysis only — never auto-executed)</span>
            {sol.codeBlock.complexity && <span>Complexity: {sol.codeBlock.complexity}</span>}
          </div>
          <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap">{sol.codeBlock.code}</pre>
          {(sol.codeBlock.sampleInput || sol.codeBlock.sampleOutput) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800 text-xs font-mono">
              <div><span className="text-slate-400">Sample Input:</span> {sol.codeBlock.sampleInput}</div>
              <div><span className="text-slate-400">Sample Output:</span> {sol.codeBlock.sampleOutput}</div>
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl bg-[#1B4332] text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="text-xs uppercase tracking-wider text-emerald-200 font-semibold">7. Final Answer</div>
          <div className="text-xl font-bold mt-0.5">{sol.finalAnswer}</div>
        </div>
        <CheckCircle2 className="w-7 h-7 text-emerald-300 shrink-0" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5">
          <div className="text-xs font-bold uppercase text-emerald-800 dark:text-emerald-300 mb-1">8. Verification Check</div>
          <p className="text-emerald-900 dark:text-emerald-100">{sol.verification}</p>
        </div>
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3.5">
          <div className="text-xs font-bold uppercase text-amber-800 dark:text-amber-300 mb-1">9. Learning Tip</div>
          <p className="text-amber-900 dark:text-amber-100">{sol.learningTip}</p>
        </div>
      </div>

      {reportOpen && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 p-4 space-y-2">
          <div className="text-sm font-semibold text-red-800 dark:text-red-300">Report incorrect or unclear solution</div>
          <textarea
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            rows={2}
            placeholder="Describe what looked wrong so admins can review..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <button
            onClick={handleReportIssue}
            className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium"
          >
            Submit Report
          </button>
        </div>
      )}

      {activeTab === 'solver' && (
        <div className="pt-2 flex gap-2">
          <input
            value={followUpText}
            onChange={(e) => setFollowUpText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && followUpText.trim()) void handleSolve(followUpText);
            }}
            placeholder="Ask a follow-up question (e.g., explain step 2 simpler, or try another value)..."
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm"
          />
          <button
            onClick={() => void handleSolve(followUpText)}
            disabled={solving || !followUpText.trim()}
            className="px-4 py-2.5 rounded-xl bg-[#2D6A4F] hover:bg-[#1B4332] disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5"
          >
            <Send className="w-4 h-4" /> Follow Up
          </button>
        </div>
      )}
    </div>
  );

  const fmtTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="rounded-3xl bg-gradient-to-br from-[#1B4332] via-[#2D6A4F] to-[#1B4332] text-white p-7 sm:p-8 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-emerald-100 text-xs font-semibold">
              <Brain className="w-3.5 h-3.5" /> EcoNova AI Intelligence Center
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Logical Reasoning, Math Lab &amp; Decision Engine
            </h1>
            <p className="text-emerald-100 text-sm sm:text-base">
              Solve aptitude, puzzles, coding logic, and image problems with verified step-by-step math, multilingual support, live EcoNova operational decisions, and timed mock tests.
            </p>
          </div>
          {geminiConfigured === false && (
            <div className="rounded-xl bg-amber-500/20 border border-amber-300/40 px-4 py-2.5 text-xs text-amber-100 max-w-xs">
              <strong>Offline Math Ready:</strong> Deterministic calculators work immediately. Configure the server AI key in settings for AI reasoning &amp; quiz generation.
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { id: 'solver' as IntelTab, label: 'Problem Solver', icon: Sparkles },
          { id: 'math-lab' as IntelTab, label: 'Math & Series Lab', icon: Calculator },
          { id: 'decisions' as IntelTab, label: 'Operational Decisions', icon: Route },
          { id: 'mock-tests' as IntelTab, label: 'Quiz & Mock Tests', icon: ClipboardList },
          { id: 'dashboard' as IntelTab, label: 'My Dashboard', icon: LayoutDashboard },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setError(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition ${
                active
                  ? 'bg-[#1B4332] text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: PROBLEM SOLVER */}
      {activeTab === 'solver' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={categoryHint}
                onChange={(e) => setCategoryHint(e.target.value as '' | ReasoningCategory)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {CATEGORY_HINTS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as VoiceLanguage)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {LANG_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
              <select
                value={explanationStyle}
                onChange={(e) => setExplanationStyle(e.target.value as 'detailed' | 'concise')}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="detailed">Detailed step-by-step</option>
                <option value="concise">Concise summary steps</option>
              </select>
            </div>

            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={4}
              placeholder="Enter any math problem, number series (e.g. 2, 6, 12, 20, ?), logical reasoning puzzle, blood relation, syllogism, or C/C++/Python/Java/JS coding question..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm focus:ring-2 focus:ring-[#2D6A4F]/40 outline-none"
            />

            {imageDataUrl && (
              <div className="relative inline-block rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                <img src={imageDataUrl} alt="Uploaded problem" className="max-h-40 object-contain" />
                <button
                  onClick={() => setImageDataUrl(null)}
                  className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/70 text-white"
                  title="Remove image"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleImageSelect(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ImageIcon className="w-4 h-4" /> Upload Image Question
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-sm font-medium ${
                    listening
                      ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {listening ? 'Stop Dictation' : 'Voice Input'}
                </button>
              </div>
              <button
                onClick={() => void handleSolve()}
                disabled={solving || (!question.trim() && !imageDataUrl)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-sm font-bold shadow-sm"
              >
                {solving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                Solve Step-by-Step
              </button>
            </div>
          </div>

          {currentSolution && renderSolutionCard(currentSolution)}
        </div>
      )}

      {/* TAB 2: DETERMINISTIC MATH & SERIES LAB */}
      {activeTab === 'math-lab' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Deterministic Math &amp; Pattern Lab</h2>
              <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 font-semibold">
                Safe Parser — Works Offline — Verified Math Engine
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['arithmetic', 'Arithmetic'],
                  ['percentage', 'Percentages'],
                  ['fraction', 'Fractions'],
                  ['ratio', 'Ratios'],
                  ['average', 'Average'],
                  ['profit-loss', 'Profit & Loss'],
                  ['interest', 'SI / CI'],
                  ['time-work', 'Time & Work'],
                  ['speed-distance-time', 'Speed / Dist'],
                  ['geometry', 'Geometry'],
                  ['statistics', 'Statistics'],
                  ['probability', 'Probability'],
                  ['series', 'Number Series'],
                ] as [CalcMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => setCalcMode(m)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    calcMode === m
                      ? 'bg-[#2D6A4F] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              {calcMode === 'arithmetic' && (
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="text-xs font-semibold text-slate-500">Expression (+ - * / ^ % sqrt() abs() pi)</label>
                  <input
                    value={calcParams.expression}
                    onChange={(e) => setCalcParams({ ...calcParams, expression: e.target.value })}
                    className="w-full mt-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono"
                  />
                </div>
              )}
              {calcMode === 'percentage' && (
                <>
                  <select
                    value={calcParams.operation}
                    onChange={(e) => setCalcParams({ ...calcParams, operation: e.target.value })}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                  >
                    <option value="percent-of">A% of B</option>
                    <option value="what-percent">A is what % of B</option>
                    <option value="percent-change">% change from A to B</option>
                  </select>
                  <input type="number" value={calcParams.a} onChange={(e) => setCalcParams({ ...calcParams, a: e.target.value })} placeholder="A" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.b} onChange={(e) => setCalcParams({ ...calcParams, b: e.target.value })} placeholder="B" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {calcMode === 'fraction' && (
                <>
                  <input type="number" value={calcParams.n1} onChange={(e) => setCalcParams({ ...calcParams, n1: e.target.value })} placeholder="Numerator 1" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.d1} onChange={(e) => setCalcParams({ ...calcParams, d1: e.target.value })} placeholder="Denominator 1" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <select value={calcParams.op} onChange={(e) => setCalcParams({ ...calcParams, op: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                    <option value="+">+</option>
                    <option value="-">-</option>
                    <option value="*">×</option>
                    <option value="/">÷</option>
                  </select>
                  <div className="flex gap-2">
                    <input type="number" value={calcParams.n2} onChange={(e) => setCalcParams({ ...calcParams, n2: e.target.value })} placeholder="Num 2" className="w-1/2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input type="number" value={calcParams.d2} onChange={(e) => setCalcParams({ ...calcParams, d2: e.target.value })} placeholder="Den 2" className="w-1/2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  </div>
                </>
              )}
              {calcMode === 'ratio' && (
                <>
                  <input type="number" value={calcParams.total} onChange={(e) => setCalcParams({ ...calcParams, total: e.target.value })} placeholder="Total" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input value={calcParams.ratio} onChange={(e) => setCalcParams({ ...calcParams, ratio: e.target.value })} placeholder="e.g. 2:3:5" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {(calcMode === 'average' || calcMode === 'statistics' || calcMode === 'series') && (
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="text-xs font-semibold text-slate-500">Comma-separated numbers</label>
                  <input value={calcParams.values} onChange={(e) => setCalcParams({ ...calcParams, values: e.target.value })} placeholder="2, 6, 12, 20, 30" className="w-full mt-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono" />
                </div>
              )}
              {calcMode === 'profit-loss' && (
                <>
                  <input type="number" value={calcParams.costPrice} onChange={(e) => setCalcParams({ ...calcParams, costPrice: e.target.value })} placeholder="Cost Price" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.sellingPrice} onChange={(e) => setCalcParams({ ...calcParams, sellingPrice: e.target.value })} placeholder="Selling Price" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {calcMode === 'interest' && (
                <>
                  <select value={calcParams.interestType} onChange={(e) => setCalcParams({ ...calcParams, interestType: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                    <option value="simple">Simple Interest</option>
                    <option value="compound">Compound Interest</option>
                  </select>
                  <input type="number" value={calcParams.principal} onChange={(e) => setCalcParams({ ...calcParams, principal: e.target.value })} placeholder="Principal" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.rate} onChange={(e) => setCalcParams({ ...calcParams, rate: e.target.value })} placeholder="Rate % p.a." className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.time} onChange={(e) => setCalcParams({ ...calcParams, time: e.target.value })} placeholder="Time (years)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {calcMode === 'time-work' && (
                <>
                  <input type="number" value={calcParams.daysA} onChange={(e) => setCalcParams({ ...calcParams, daysA: e.target.value })} placeholder="Person A days" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.daysB} onChange={(e) => setCalcParams({ ...calcParams, daysB: e.target.value })} placeholder="Person B days" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {calcMode === 'speed-distance-time' && (
                <>
                  <select value={calcParams.solveFor} onChange={(e) => setCalcParams({ ...calcParams, solveFor: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                    <option value="speed">Solve for Speed</option>
                    <option value="distance">Solve for Distance</option>
                    <option value="time">Solve for Time</option>
                  </select>
                  <input type="number" value={calcParams.distance} onChange={(e) => setCalcParams({ ...calcParams, distance: e.target.value })} placeholder="Distance (km)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.speed} onChange={(e) => setCalcParams({ ...calcParams, speed: e.target.value })} placeholder="Speed (km/h)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.time} onChange={(e) => setCalcParams({ ...calcParams, time: e.target.value })} placeholder="Time (hours)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {calcMode === 'geometry' && (
                <>
                  <select value={calcParams.shape} onChange={(e) => setCalcParams({ ...calcParams, shape: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                    <option value="circle">Circle (r)</option>
                    <option value="rectangle">Rectangle / Cuboid</option>
                    <option value="triangle">Triangle (b, h)</option>
                    <option value="cylinder">Cylinder (r, h)</option>
                    <option value="sphere">Sphere (r)</option>
                  </select>
                  <input type="number" value={calcParams.a} onChange={(e) => setCalcParams({ ...calcParams, a: e.target.value })} placeholder="a / radius / length" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.b} onChange={(e) => setCalcParams({ ...calcParams, b: e.target.value })} placeholder="b / width / height" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input type="number" value={calcParams.c} onChange={(e) => setCalcParams({ ...calcParams, c: e.target.value })} placeholder="c / depth (optional)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                </>
              )}
              {calcMode === 'probability' && (
                <>
                  <select value={calcParams.probMode} onChange={(e) => setCalcParams({ ...calcParams, probMode: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                    <option value="simple">Simple P(E)</option>
                    <option value="nCr">Combinations nCr</option>
                    <option value="nPr">Permutations nPr</option>
                  </select>
                  {calcParams.probMode === 'simple' ? (
                    <>
                      <input type="number" value={calcParams.favorable} onChange={(e) => setCalcParams({ ...calcParams, favorable: e.target.value })} placeholder="Favorable" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input type="number" value={calcParams.total} onChange={(e) => setCalcParams({ ...calcParams, total: e.target.value })} placeholder="Total" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    </>
                  ) : (
                    <>
                      <input type="number" value={calcParams.n} onChange={(e) => setCalcParams({ ...calcParams, n: e.target.value })} placeholder="n" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                      <input type="number" value={calcParams.r} onChange={(e) => setCalcParams({ ...calcParams, r: e.target.value })} placeholder="r" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    </>
                  )}
                </>
              )}
            </div>

            <button
              onClick={() => void handleCalcSolve()}
              disabled={calcLoading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-bold"
            >
              {calcLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calculator className="w-4 h-4" />}
              Compute &amp; Verify
            </button>
          </div>
          {currentSolution && renderSolutionCard(currentSolution)}
        </div>
      )}

      {/* TAB 3: OPERATIONAL DECISIONS */}
      {activeTab === 'decisions' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Live EcoNova Operational Decision Engine</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Every recommendation is computed directly from real EcoNova database records (zero mock metrics).
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={decisionType}
                onChange={(e) => setDecisionType(e.target.value as OperationalDecisionType)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="slot-availability">Pickup Slot Availability</option>
                <option value="driver-assignment">Driver Assignment Ranking</option>
                <option value="route-optimization">Route Optimization (Haversine GPS)</option>
                <option value="missed-pickups">Missed / Overdue Pickup Detection</option>
                <option value="suspicious-activity">Suspicious Activity &amp; EcoPoints Alerts</option>
                <option value="complaint-analysis">Complaint Classification &amp; Queue</option>
              </select>
              {decisionType === 'slot-availability' && (
                <input
                  type="date"
                  value={decisionDate}
                  onChange={(e) => setDecisionDate(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              )}
              {decisionType === 'complaint-analysis' && (
                <input
                  value={complaintSample}
                  onChange={(e) => setComplaintSample(e.target.value)}
                  placeholder="Optional: paste complaint text to classify..."
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              )}
              <button
                onClick={() => void handleRunDecision()}
                disabled={decisionLoading}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-bold"
              >
                {decisionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                Analyze Live Data
              </button>
            </div>
          </div>

          {complaintClass && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm">
              <strong>Auto-Classification:</strong> {complaintClass.category} · Priority: <strong>{complaintClass.priority}</strong> — {complaintClass.summary}
            </div>
          )}

          {decisionResult && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-slate-900 dark:text-white">{decisionResult.summary}</h3>
                <span className="text-xs text-slate-500">{decisionResult.dataSource}</span>
              </div>
              <ul className="list-disc pl-5 text-sm text-[#1B4332] dark:text-emerald-300 space-y-1">
                {decisionResult.recommendations.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
              {decisionResult.items.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 text-left text-slate-500">
                        {Object.keys(decisionResult.items[0]).map((k) => (
                          <th key={k} className="py-2 pr-4 font-semibold uppercase">{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {decisionResult.items.map((row, idx) => (
                        <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                          {Object.values(row).map((v, j) => (
                            <td key={j} className="py-2 pr-4 text-slate-700 dark:text-slate-300">
                              {v === null || v === undefined ? '—' : String(v)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No matching live records found for this query.</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: QUIZ & MOCK TESTS */}
      {activeTab === 'mock-tests' && (
        <div className="space-y-6">
          {!activeTest && (
            <>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-4">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">AI Question Generator &amp; Mock Test Builder</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input value={genSubject} onChange={(e) => setGenSubject(e.target.value)} placeholder="Subject" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <input value={genTopic} onChange={(e) => setGenTopic(e.target.value)} placeholder="Topic" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  <select value={genDifficulty} onChange={(e) => setGenDifficulty(e.target.value as ReasoningDifficulty)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                    <option value="Expert">Expert</option>
                  </select>
                  <div className="flex gap-2">
                    <input type="number" min={1} max={12} value={genCount} onChange={(e) => setGenCount(Number(e.target.value))} title="Questions count" className="w-1/2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                    <input type="number" min={2} max={120} value={genDuration} onChange={(e) => setGenDuration(Number(e.target.value))} title="Minutes" className="w-1/2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['mcq', 'true-false', 'fill-blank', 'short-answer', 'puzzle', 'math-problem'] as PracticeQuestionType[]).map((qt) => {
                    const checked = genTypes.includes(qt);
                    return (
                      <button
                        key={qt}
                        type="button"
                        onClick={() =>
                          setGenTypes((prev) =>
                            checked ? prev.filter((x) => x !== qt) : [...prev, qt]
                          )
                        }
                        className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                          checked
                            ? 'bg-[#1B4332] text-white border-[#1B4332]'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {qt}
                      </button>
                    );
                  })}
                </div>
                <button
                  onClick={() => void handleGenerateTest()}
                  disabled={generatingTest}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-50 text-white text-sm font-bold"
                >
                  {generatingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  Generate &amp; Start Timed Test
                </button>
              </div>

              {testsList.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-sm space-y-3">
                  <h3 className="font-bold text-slate-900 dark:text-white">Your Generated Mock Tests</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {testsList.map((t) => (
                      <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-sm text-slate-900 dark:text-white">{t.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {t.questionIds.length} Qs · {t.durationMinutes} min · {t.difficulty}
                          </div>
                        </div>
                        <button
                          onClick={() => void handleStartSavedTest(t.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#2D6A4F] text-white text-xs font-semibold"
                        >
                          Retake
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Active test runner — NO correct answers revealed mid-test */}
          {activeTest && !lastAttempt && activeQuestions[activeIdx] && (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
              <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white">{activeTest.title}</h3>
                    <div className="text-xs text-slate-500">Question {activeIdx + 1} of {activeQuestions.length} · Answers graded on submit</div>
                  </div>
                  <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-mono font-bold ${secondsLeft < 60 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-800'}`}>
                    <Clock className="w-4 h-4" /> {fmtTimer(secondsLeft)}
                  </div>
                </div>

                {(() => {
                  const q = activeQuestions[activeIdx];
                  return (
                    <div className="space-y-4">
                      <div className="text-base font-semibold text-slate-900 dark:text-white">{q.prompt}</div>
                      {q.options && q.options.length > 0 ? (
                        <div className="space-y-2">
                          {q.options.map((opt) => {
                            const selected = answers[q.id] === opt;
                            return (
                              <button
                                key={opt}
                                onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                                className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition ${
                                  selected
                                    ? 'border-[#1B4332] bg-[#1B4332]/10 font-semibold text-[#1B4332] dark:text-emerald-200'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          value={answers[q.id] ?? ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder="Type your answer..."
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm"
                        />
                      )}
                      {q.hint && (
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5" /> Hint: {q.hint}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex gap-2">
                    <button
                      onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                      disabled={activeIdx === 0}
                      className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      onClick={() =>
                        setReviewFlags((prev) => {
                          const qid = activeQuestions[activeIdx].id;
                          return { ...prev, [qid]: !prev[qid] };
                        })
                      }
                      className="px-4 py-2 rounded-xl border border-amber-300 text-amber-700 dark:text-amber-300 text-sm font-medium"
                    >
                      {reviewFlags[activeQuestions[activeIdx].id] ? 'Unmark Review' : 'Mark for Review'}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    {activeIdx < activeQuestions.length - 1 ? (
                      <button
                        onClick={() => setActiveIdx((i) => Math.min(activeQuestions.length - 1, i + 1))}
                        className="px-4 py-2 rounded-xl bg-[#2D6A4F] text-white text-sm font-semibold"
                      >
                        Next
                      </button>
                    ) : (
                      <button
                        onClick={() => void handleSubmitTest()}
                        disabled={submittingTest}
                        className="px-5 py-2 rounded-xl bg-[#1B4332] text-white text-sm font-bold"
                      >
                        {submittingTest ? 'Grading...' : 'Submit Test'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 h-fit">
                <div className="text-sm font-bold">Question Palette</div>
                <div className="grid grid-cols-5 gap-2">
                  {activeQuestions.map((q, idx) => {
                    const answered = Boolean(answers[q.id]?.trim());
                    const flagged = Boolean(reviewFlags[q.id]);
                    return (
                      <button
                        key={q.id}
                        onClick={() => setActiveIdx(idx)}
                        className={`h-9 rounded-lg text-xs font-bold border ${
                          idx === activeIdx
                            ? 'ring-2 ring-[#1B4332]'
                            : ''
                        } ${
                          flagged
                            ? 'bg-amber-100 border-amber-400 text-amber-900'
                            : answered
                            ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
                <button
                  onClick={() => void handleSubmitTest()}
                  disabled={submittingTest}
                  className="w-full py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-sm font-bold"
                >
                  Submit &amp; View Results
                </button>
              </div>
            </div>
          )}

          {/* Post-submit results */}
          {lastAttempt && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    Result: {lastAttempt.scorePct}% ({lastAttempt.correctCount}/{lastAttempt.totalQuestions})
                  </h3>
                  <div className="text-xs text-slate-500">Time taken: {lastAttempt.timeTakenSec}s</div>
                </div>
                <button
                  onClick={() => {
                    setActiveTest(null);
                    setLastAttempt(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold"
                >
                  Back to Generator
                </button>
              </div>
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-4 text-sm space-y-1">
                <div className="font-bold text-[#1B4332] dark:text-emerald-300">Improvement Recommendations</div>
                {lastAttempt.improvementTips.map((tip, i) => <div key={i}>• {tip}</div>)}
              </div>
              <div className="space-y-3">
                {lastAttempt.results.map((r, i) => (
                  <div key={r.questionId} className={`rounded-xl border p-4 text-sm ${r.isCorrect ? 'border-emerald-200 bg-emerald-50/40 dark:bg-emerald-950/20' : 'border-red-200 bg-red-50/40 dark:bg-red-950/20'}`}>
                    <div className="font-semibold text-slate-900 dark:text-white">{i + 1}. {r.prompt}</div>
                    <div className="mt-1 text-xs">
                      Your answer: <strong>{r.userAnswer || '(blank)'}</strong> · Correct: <strong>{r.correctAnswer}</strong>
                    </div>
                    <div className="mt-1.5 text-slate-700 dark:text-slate-300">{r.explanation}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: PERSONAL DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Personal Reasoning Dashboard</h2>
            <button onClick={() => void loadDashboard()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332] dark:text-emerald-300">
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDash ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {dashboard && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  ['Questions Solved', dashboard.totalSolved],
                  ['Bookmarked', dashboard.savedCount],
                  ['Mock Tests Taken', dashboard.testsTaken],
                  ['Average Accuracy', `${dashboard.averageAccuracyPct}%`],
                ].map(([label, val]) => (
                  <div key={String(label)} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5">
                    <div className="text-xs font-semibold text-slate-500 uppercase">{label}</div>
                    <div className="text-2xl font-extrabold text-[#1B4332] dark:text-emerald-300 mt-1">{val}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3">
                  <h3 className="font-bold text-sm">Recent Solved Questions</h3>
                  {dashboard.recentQuestions.length === 0 ? (
                    <p className="text-sm text-slate-500">No solved questions yet.</p>
                  ) : (
                    dashboard.recentQuestions.map((q) => (
                      <button
                        key={q.id}
                        onClick={() => {
                          setCurrentSolution(q.solution);
                          setCurrentRecord(q);
                          setActiveTab('solver');
                        }}
                        className="w-full text-left rounded-xl border border-slate-100 dark:border-slate-800 p-3 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <div className="text-sm font-semibold truncate">{q.question}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{q.category} · Ans: {q.solution.finalAnswer}</div>
                      </button>
                    ))
                  )}
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3">
                  <h3 className="font-bold text-sm">Weak Topics to Practice</h3>
                  {dashboard.weakTopics.length === 0 ? (
                    <p className="text-sm text-slate-500">Complete a mock test to unlock topic-wise insights.</p>
                  ) : (
                    dashboard.weakTopics.map((w) => (
                      <div key={w.topic} className="flex items-center justify-between text-sm rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-2">
                        <span>{w.topic}</span>
                        <span className={`font-bold ${w.accuracyPct < 60 ? 'text-red-600' : 'text-amber-600'}`}>
                          {w.accuracyPct}% ({w.attempts} Qs)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
