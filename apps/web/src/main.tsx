import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { appRouter } from "./app/router.js";

createRoot(document.getElementById("root")!).render(<RouterProvider router={appRouter} />);
