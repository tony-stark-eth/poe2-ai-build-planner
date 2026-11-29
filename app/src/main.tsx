import { render } from "preact";
import { tools } from "./engine/app-session";
import { startMcpHost } from "./tools/mcp-host";
import { App } from "./ui/App";
import "./ui/styles.css";

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app element");
render(<App />, root);
void startMcpHost(tools);
