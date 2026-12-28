// Rebuild the checked-in, directly importable n8n files. These IDs name
// credential slots. Actual keys enter n8n only via import:credentials.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

export const inbound = {
  id: "llVerifyEvent001",
  name: "LendLoop / verify events",
};
export const outbound = {
  id: "llSignReceipt001",
  name: "LendLoop / sign callbacks",
};
// The name Convex has on the Compose network. start.mjs swaps in a hosted origin.
export const site = "http://convex:3211";
const errorId = "llErrors00000001";
const uuid = (name) =>
  createHash("sha256")
    .update(name)
    .digest("hex")
    .slice(0, 32)
    .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");

function graph(id, name) {
  const nodes = [],
    connections = {};
  function node(name, type, typeVersion, x, y, parameters, extra = {}) {
    nodes.push({
      id: uuid(id + name),
      name,
      type: "n8n-nodes-base." + type,
      typeVersion,
      position: [x * 230, y * 180],
      parameters,
      ...extra,
    });
    return name;
  }
  function link(from, to, branch = 0) {
    const { main } = (connections[from] ??= { main: [] });
    (main[branch] ??= []).push({ node: to, type: "main", index: 0 });
    return to;
  }
  function code(name, x, y, jsCode) {
    return node(name, "code", 2, x, y, { jsCode });
  }
  function branch(name, x, y, expression) {
    return node(name, "if", 2.2, x, y, {
      conditions: {
        options: { caseSensitive: true, typeValidation: "strict", version: 2 },
        conditions: [
          {
            id: uuid(name),
            leftValue: expression,
            rightValue: "",
            operator: { type: "boolean", operation: "true", singleValue: true },
          },
        ],
        combinator: "and",
      },
      options: {},
    });
  }
  function respond(name, x, y, status) {
    return node(name, "respondToWebhook", 1.4, x, y, {
      respondWith: "json",
      responseBody: JSON.stringify({ ok: status < 300 }),
      options: { responseCode: status },
    });
  }
  function mac(name, x, y, path, time, body, credential) {
    return node(
      name,
      "crypto",
      2,
      x,
      y,
      {
        action: "hmac",
        type: "SHA256",
        binaryData: false,
        encoding: "hex",
        dataPropertyName: "mac",
        value:
          "={{ ['v1','POST','" +
          path +
          "'," +
          time +
          "," +
          body +
          "].join('\\n') }}",
      },
      { credentials: { crypto: credential } },
    );
  }
  function webhook(path) {
    const start = node(
      "Receive signed POST",
      "webhook",
      2.1,
      0,
      0,
      { httpMethod: "POST", path, responseMode: "responseNode", options: {} },
      { webhookId: uuid(id) },
    );
    const compute = link(
      start,
      mac(
        "Recompute signature",
        1,
        0,
        "/webhook/" + path,
        "$json.headers['x-loop-time']",
        "$json.body?.payload",
        inbound,
      ),
    );
    const check = link(
      compute,
      code(
        "Check time and MAC",
        2,
        0,
        `const { timingSafeEqual } = require("crypto");
const { headers, body, mac } = $input.first().json;
const time = headers["x-loop-time"];
const sig = headers["x-loop-signature"];
const valid = typeof body?.payload === "string" && body.payload.length <= 2048 &&
  Object.keys(body).length === 1 && /^\\d{10}$/.test(time) &&
  Math.abs(Math.floor(Date.now()/1000) - Number(time)) <= 300 &&
  /^[0-9a-f]{64}$/.test(sig) &&
  timingSafeEqual(Buffer.from(mac, "hex"), Buffer.from(sig,"hex"));
return [{json:valid ? {ok:true, data:JSON.parse(body.payload)} : {ok:false}}];`,
      ),
    );
    const gate = link(check, branch("Authenticated?", 3, 0, "={{ $json.ok }}"));
    link(gate, respond("Reject", 4, 1, 401), 1);
    return gate;
  }
  // Generate the bytes exactly once, after all untrusted fields are dropped.
  function post(from, name, x, y, route, makeBodies, output = 0) {
    const path = "/automation/" + route;
    const prepare = link(
      from,
      code(
        "Prepare " + name,
        x,
        y,
        makeBodies +
          `
const time = String(Math.floor(Date.now()/1000));
return bodies.map(body => ({json:{time, payload:JSON.stringify(body)}}));`,
      ),
      output,
    );
    const sign = link(
      prepare,
      mac(
        "Sign " + name,
        x + 1,
        y,
        path,
        "$json.time",
        "$json.payload",
        outbound,
      ),
    );
    return link(
      sign,
      node(
        name,
        "httpRequest",
        4.2,
        x + 2,
        y,
        {
          method: "POST",
          url: site + path,
          sendHeaders: true,
          headerParameters: {
            parameters: [
              { name: "x-loop-time", value: "={{ $json.time }}" },
              { name: "x-loop-signature", value: "={{ $json.mac }}" },
            ],
          },
          sendBody: true,
          contentType: "raw",
          rawContentType: "application/json",
          body: "={{ $json.payload }}",
          options: {
            timeout: 5000,
            redirect: { redirect: { followRedirects: false } },
          },
        },
        { retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 },
      ),
    );
  }
  function save(file) {
    const workflow = {
      id,
      name,
      active: true,
      nodes,
      connections,
      settings: {
        timezone: "UTC",
        executionOrder: "v1",
        saveDataSuccessExecution: "none",
        saveDataErrorExecution: "none",
        saveManualExecutions: false,
        ...(id === errorId ? {} : { errorWorkflow: errorId }),
      },
    };
    writeFileSync(
      new URL("./workflows/" + file + ".json", import.meta.url),
      JSON.stringify(workflow, null, 2) + "\n",
    );
  }
  return { node, link, branch, respond, webhook, post, save };
}

export async function generate() {
  const { messages, reminder } = await import("../lib/messages.ts");
  const events = graph("llEvents00000001", "LendLoop / request notifications");
  const sent = events.post(
    events.webhook("lendloop-events"),
    "Log notification",
    4,
    0,
    "receipt",
    `const { event, status } = $input.first().json.data;
const messages = ${JSON.stringify(messages, null, 2)};
if (!Object.hasOwn(messages,status)) throw Error("Unexpected event");
const bodies = [{ event, message:messages[status] }];`,
  );
  events.link(sent, events.respond("Acknowledge", 7, 0, 200));
  events.save("requests");

  const daily = graph("llOverdue0000001", "LendLoop / daily overdue reminders");
  const manual = daily.link(
    daily.webhook("lendloop-sweep"),
    daily.respond("Run now", 4, 0, 202),
  );
  const schedule = daily.node(
    "Every day at 09 UTC",
    "scheduleTrigger",
    1.2,
    4,
    -1,
    {
      rule: {
        interval: [
          {
            field: "days",
            daysInterval: 1,
            triggerAtHour: 9,
            triggerAtMinute: 0,
          },
        ],
      },
    },
  );
  const fetch = daily.post(
    schedule,
    "Find overdue loans",
    5,
    -1,
    "overdue",
    "const bodies = [{}];",
  );
  daily.link(manual, "Prepare Find overdue loans");
  const due = daily.link(
    fetch,
    daily.branch("Anything due?", 8, -1, "={{ $json.items.length > 0 }}"),
  );
  const reminders = daily.post(
    due,
    "Log each reminder",
    9,
    -2,
    "reminder",
    `const bodies = $input.first().json.items.map(({loan,day}) => ({
  loan, day, message:${JSON.stringify(reminder)}
}));`,
  );
  daily.post(
    reminders,
    "Record completed run",
    12,
    -1,
    "complete",
    // Execution ids start again from 1 when the n8n volume is replaced. The time
    // keeps a new run from looking like an old one. Retries resend these bytes.
    'const bodies = [{run:$execution.id + "-" + Date.now()}];',
  );
  daily.link(due, "Prepare Record completed run", 1);
  daily.save("overdue");

  const errors = graph(errorId, "LendLoop / workflow failures");
  const failed = errors.node("On failure", "errorTrigger", 1, 0, 0, {});
  errors.post(
    failed,
    "Report failure",
    1,
    0,
    "failure",
    `const { workflow,execution,trigger } = $input.first().json;
const source = workflow?.id === "llOverdue0000001" ? "overdue" : "requests";
const bodies = [{run:(execution?.id ?? $execution.id) + "-" + Date.now(),source}];`,
  );
  errors.save("errors");
}

if (
  process.argv[1] &&
  import.meta.url === new URL("file://" + process.argv[1]).href
)
  await generate();
