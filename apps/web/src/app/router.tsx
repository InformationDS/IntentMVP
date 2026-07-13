import type { RouteObject } from "react-router-dom";
import { Navigate, createBrowserRouter } from "react-router-dom";
import { AppShell } from "./AppShell.js";

function PlaceholderPage({ name }: { name: string }) {
  return <h1>{name}</h1>;
}

export const appRoutes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate replace to="/assistant" /> },
      { path: "assistant", element: <PlaceholderPage name="AI 助手" /> },
      { path: "lessons", element: <PlaceholderPage name="课程管理" /> },
      { path: "students", element: <PlaceholderPage name="学员管理" /> },
      { path: "training-records", element: <PlaceholderPage name="训练记录" /> },
      { path: "activity", element: <PlaceholderPage name="活动记录" /> },
      { path: "configuration", element: <PlaceholderPage name="系统配置" /> }
    ]
  }
];

export const appRouter = createBrowserRouter(appRoutes);
