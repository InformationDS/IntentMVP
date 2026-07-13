import { NavLink, Outlet } from "react-router-dom";

const navigationEntries = [
  { to: "/assistant", label: "AI 助手" },
  { to: "/lessons", label: "课程管理" },
  { to: "/students", label: "学员管理" },
  { to: "/training-records", label: "训练记录" },
  { to: "/activity", label: "操作记录" },
  { to: "/configuration", label: "系统配置" }
] as const;

export function AppShell() {
  return (
    <div>
      <nav aria-label="主导航">
        {navigationEntries.map(({ to, label }) => (
          <NavLink key={to} to={to}>
            {label}
          </NavLink>
        ))}
      </nav>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
