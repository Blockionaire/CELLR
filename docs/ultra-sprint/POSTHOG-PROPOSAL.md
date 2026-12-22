# PostHog EU Cloud: product analytics, privacy and rollout design

**Status: P1 proposal, planning only.** Recorded 2026-12-22 under `H15/PRD-NLPG-024`, package CST-002 / ops, with APP
and INF. It is meant to be decided before the wider external beta. The request reached the coordinator through another
agent session; the owner still has to confirm it (OD-020). **Nothing here is approved to build:** no code, SDK, external
tracking, account, spend, configuration, migration, activation or release.

## The question to decide

CELLR already has first-party events (`packages/domain/src/analytics.ts`), stored in its own database and described in
[METRICS.md](../METRICS.md). PostHog would add funnels, retention cohorts and later A/B tests for web and iPhone. It
would also be a new processor, a consent prompt and a longer App Store privacy label. The design must therefore first
show which of the questions below the existing events and database cannot answer, and compare PostHog with extending the
admin metrics.

## Source of truth

CELLR's database stays the source for activation, bottles, AI cost and payments. PostHog would only ever hold a copy of
allowed events, and no product decision, allowance or invoice may read from it.

## Measures to define

Each gets one written definition, its source, and the event that feeds it. Extend METRICS.md rather than start a second
dictionary.

| Measure                                     | To settle in the design                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Monthly actively managed cellars (main KPI) | Which actions count as managing; per household, not per person                                          |
| Onboarding → first bottle within 5 minutes  | Start point; server time at both ends                                                                   |
| Scan → saved bottle                         | Per scan, retries counted once; bulk scan separately                                                    |
| 3D cellar, Sommelier, purchase check        | Use per active household; an opened screen is not yet use                                               |
| Retention at 7, 30 and 90 days              | Cohort day and what counts as a return                                                                  |
| Partner attribution                         | Partner code only, never personal partner data; depends on PRD-NLPG-032                                 |
| Trial → Premium                             | From server-side billing events, once billing exists (OD-012)                                           |
| A/B tests (later)                           | After consent and sample sizes are known; never on safety, privacy or price without a separate decision |

## Events

- Reuse the existing event names. Propose a new one only when a measure needs it.
- Give **each event its own list of allowed fields and values**. Today's schema limits size and shape and refuses an
  `@`, but accepts any short text, so it does not by itself keep sensitive text out.
- Avoid double counting: one sender per event (server or client, not both), one id per event for de-duplication, and a
  test that a retry counts once.
- Never send: label or chat content, photos, wine names, prices, free text, raw person, household or bottle ids, or
  URLs.

## Privacy and App Store

- Opt-in, off by default, separate from AI consent, and as easy to withdraw as to give. Withdrawal stops sending at
  once.
- Do Not Track and Global Privacy Control win over an earlier opt-in on the web.
- No autocapture, session recording, heatmaps, surveys or automatic page and screen tracking. IP addresses are not
  stored.
- A separate pseudonymous id. Whether data can then still be found for deletion must be designed, not assumed.
- Set a retention period for PostHog **and** for `analytics_events`, which has none today. Account deletion and
  withdrawal remove the person's data in both.
- Before any use: processing agreement, EU hosting and sub-processors checked, the privacy policy updated, and the App
  Store privacy label and privacy manifest reviewed.
- **Conflict to resolve:** the [iPhone plan](../mobile/NATIVE-APP-PLAN.md) sends no analytics events in version 1, to
  keep the privacy label small. This proposal asks for iPhone analytics. Recommendation: keep version 1 without it and
  decide for 1.1.

## Cost, safety and rollout

- Free allowance only, with a hard spending limit of zero set before the first event, and an alert well below the
  allowance. Prices and limits are to be checked when the decision is made (OD-019).
- An off switch on the server that stops all forwarding without an app release. If PostHog is slow or down, the app must
  not notice.
- Order: metric dictionary → field lists and tests → consent → staging with synthetic data → a small opted-in group →
  wider. Each step has its own go or stop.
- Rollback: switch off, delete the project's data, remove the secret.
- Tests: forbidden fields are refused, nothing is sent without consent or under DNT/GPC, retries count once, withdrawal
  and deletion work, and an outage has no effect.
- A build would also update the architecture register and [TOOLS.md](../TOOLS.md). Neither lists PostHog now, because it
  is not in use.

## Done when

The owner can decide on OD-020 from: the metric dictionary, the per-event field lists, the comparison with extending
the first-party metrics, the privacy and App Store review, the expected cost, and the rollout and rollback plan.
