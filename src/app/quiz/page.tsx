import { redirect } from 'next/navigation';

/** 旧路由：刷题聚合已并入 /questions?tab=quiz。 */
export default function QuizPage() {
  redirect('/questions?tab=quiz');
}
