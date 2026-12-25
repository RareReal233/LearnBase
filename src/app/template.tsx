/** 路由切换时重新挂载，触发进入淡入上移动画。 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="app-route-enter">{children}</div>;
}
