"use strict";
// Connected tools (MCP) in everyday chat. Tool servers only work through the Connected tools agent, but nobody should
// have to know that: when a message mentions MCP or one of the connected servers ("use the Roblox Studio connection"),
// this chat switches to that agent by itself. In plain chat the AI is also told the servers exist, so it never claims
// they aren't there. Big servers (dozens of tools) get shorter tool descriptions so they don't flood a small model.

// ---------- which message wants the tools? ----------
function mcpWanted(text) {
  const keys = Object.keys(MCP_MAP);
  if (!keys.length) return null;
  const low = String(text || "").toLowerCase().replace(/[_-]+/g, " ");
  if (/\bmcp\b/.test(low) || /\b(connected|connection|connector)s?\b.{0,40}\b(tool|server|studio|app)s?\b/.test(low)) return true;
  for (const k of keys) {
    const name = MCP_MAP[k].server.toLowerCase().replace(/[_-]+/g, " ").trim();
    if (name.length > 2 && low.includes(name)) return MCP_MAP[k].server;
  }
  return null;
}
const mcpServers = () => [...new Set(Object.values(MCP_MAP).map((m) => m.server))];
const mcpPretty = (n) => String(n).replace(/[_-]+/g, " ");

// ---------- switch the chat to the Connected tools agent when asked ----------
const baseSendMcpAuto = send;
send = async function () {
  const c = cur(), text = $("input").value.trim();
  if (c && !c.agent && text && !generating && !IMG.mode && BUILTIN_AGENTS.some((a) => a.id === "mcp")) {
    const hit = mcpWanted(text);
    if (hit) {
      c.agent = { id: "mcp", ws: "", file: "" }; save(); paintAgentBar(); renderHistory();
      toast("Using your connected tools" + (typeof hit === "string" ? " (" + mcpPretty(hit) + ")" : ""));
    }
  }
  return baseSendMcpAuto();
};

// ---------- in plain chat the AI still knows the servers exist ----------
const baseBuildMessagesMcp = buildMessages;
buildMessages = async function (chat, text, reply) {
  const msgs = await baseBuildMessagesMcp(chat, text, reply), servers = mcpServers();
  if (servers.length && !chat.agent) {
    const note = `Tool servers are connected to this app (${servers.map(mcpPretty).join(", ")}). In this chat you can't call them yourself. ` +
      `If the user wants one used, tell them to say which connection to use (for example "use the ${mcpPretty(servers[0])} connection") and the app switches to its Connected tools agent. Never say the connection doesn't exist.`;
    const sys = msgs.find((m) => m.role === "system");
    if (sys) sys.content += "\n\n" + note; else msgs.unshift({ role: "system", content: note });
  }
  return msgs;
};

// ---------- big servers: short tool descriptions ----------
function trimMcpPrompt() {
  const keys = Object.keys(MCP_MAP);
  if (keys.length <= 20) return;
  keys.forEach((k) => {
    const i = TOOL_INFO[k]; if (!i) return;
    const first = String(i.desc || "").replace(/ Arguments:.*$/s, "").split(/(?<=[.!?])\s/)[0];
    i.desc = first.length > 130 ? first.slice(0, 127) + "..." : first;
  });
}
const baseRefreshMcpAuto = refreshMcp;
refreshMcp = async function () { const list = await baseRefreshMcpAuto(); trimMcpPrompt(); return list; };
