import type { Metadata } from 'next';
import { listDocuments } from '@/lib/documents';
import { listExamCandidates, listExams } from '@/lib/exam/repository';
import { ExamsView } from './exams-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '考试',
};

export default function ExamsPage() {
  const exams = listExams();
  const candidates = listExamCandidates(null);
  const documents = listDocuments().map((document) => ({
    id: document.id,
    filename: document.filename,
    groupAlias: document.groupAlias,
  }));

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">考试</h1>
        <p className="mt-1 text-body app-muted">
          从已发布题库组卷，整卷作答后客观题自动判分；问答与计算题标记待评，可逐题 AI 评分或自行改判。
          考试记录独立存档，不计入错题本与复习调度。
        </p>
      </header>

      <ExamsView exams={exams} candidates={candidates} documents={documents} />
    </main>
  );
}
