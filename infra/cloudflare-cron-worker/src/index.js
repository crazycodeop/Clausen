/**
 * Cloudflare Worker Scheduled Trigger for PactForge CLM (`hosted_light` mode).
 *
 * Calls POST /api/v1/internal/jobs/drain every 10 minutes to process pending
 * outbox email retries, renewal reminder sweeps, and approval SLA escalations
 * without running an idle Celery worker process on free hosting.
 */
export default {
  async scheduled(event, env, ctx) {
    const endpoint = `${env.API_BASE_URL}/internal/jobs/drain`;

    const drainPromise = (async () => {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Cron-Secret": env.INTERNAL_CRON_SECRET || "",
        },
        body: JSON.stringify({ trigger_cron: event.cron }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Drain failed (${response.status}): ${errText}`);
      }

      const telemetry = await response.json();
      console.log("PactForge drain completed:", JSON.stringify(telemetry));
      return telemetry;
    })();

    ctx.waitUntil(drainPromise);
  },

  async fetch() {
    return new Response(
      JSON.stringify({ service: "pactforge-clm-cron-drainer", status: "ok" }),
      { headers: { "Content-Type": "application/json" } }
    );
  },
};
