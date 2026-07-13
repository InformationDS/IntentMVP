import type { RouteObject } from "react-router-dom";
import { Navigate, createBrowserRouter } from "react-router-dom";
import { ActivityPage, type ActivityPageApi } from "../features/activity/ActivityPage.js";
import { AssistantPage } from "../features/assistant/AssistantPage.js";
import { ConfigurationPage, type ConfigurationPageApi } from "../features/configuration/ConfigurationPage.js";
import { LessonsPage } from "../features/lessons/LessonsPage.js";
import { StudentsPage } from "../features/students/StudentsPage.js";
import { TrainingRecordsPage } from "../features/training/TrainingRecordsPage.js";
import { AppShell } from "./AppShell.js";

const unavailable = () => Promise.reject(new Error("API 尚未接线"));
const activityApi: ActivityPageApi = { listActivity: unavailable, getAuditDetail: unavailable };
const configurationApi: ConfigurationPageApi = {
  getConfiguration: unavailable, updateConfiguration: unavailable, addExercise: unavailable,
  updateExercise: unavailable, deactivateExercise: unavailable, clearLlmKey: unavailable,
  testLlmConnection: unavailable
};

export const appRoutes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate replace to="/assistant" /> },
      { path: "assistant", element: <AssistantPage /> },
      { path: "lessons", element: <LessonsPage /> },
      { path: "students", element: <StudentsPage /> },
      { path: "training-records", element: <TrainingRecordsPage /> },
      { path: "activity", element: <ActivityPage api={activityApi} /> },
      { path: "configuration", element: <ConfigurationPage api={configurationApi} /> }
    ]
  }
];

export const appRouter = createBrowserRouter(appRoutes);
