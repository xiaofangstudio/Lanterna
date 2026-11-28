import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { PresenterView } from "./components/PresenterView";
import "./theme.css";
import "./presenter.css";

const presenter = new URLSearchParams(window.location.search).get("presenter") === "1";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {presenter ? <PresenterView /> : <App />}
  </React.StrictMode>,
);
