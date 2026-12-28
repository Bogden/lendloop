const response = await fetch("http://127.0.0.1:5678/webhook/lendloop-events", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: '{"payload":"{}"}',
});
process.exit(response.status === 401 ? 0 : 1);
