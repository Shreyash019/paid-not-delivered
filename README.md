# Paid but Not Delivered

**Finds customers who paid but never received what they bought, and safely fixes it.**

> **Status:** In development. The checklist below shows what works today.

## The problem

A student pays ₹5,000 for a course. The payment succeeds, but the website misses the confirmation message from the payment company. The money is gone, and the course is still locked.

The customer is upset, support has to investigate, and the business may not notice until someone complains.

## The solution

This system regularly compares three records:

| Record | Question |
|---|---|
| Payment | Did the customer pay? |
| Order | What did they buy? |
| Access | Did they receive it? |

When the records don't match, it repairs the case if it is clearly safe. If anything is unclear, such as a wrong amount or a double payment, it sends the case to a person.

## What it is designed to handle

- Payment messages that are lost, repeated or out of order
- Two processes trying to fix the same order together
- Wrong amounts and duplicate payments
- Payment provider or job queue outages

## Engineering focus

- **Reliability:** a missed message is found and recovered later
- **Correctness:** one order can never give access twice
- **Safety:** unclear money cases are never fixed automatically
- **Traceability:** every repair records what changed and why

## Technology

| Area | Tools |
|---|---|
| Backend | TypeScript, NestJS |
| Database | PostgreSQL |
| Background jobs | BullMQ, Redis |
| Demo page | Next.js |
| Testing | Jest, Testcontainers |

## Progress

- [ ] Orders, payments and course access
- [ ] Payment messages with duplicate protection
- [ ] Scheduled checks and mismatch rules
- [ ] Safe repair and review list
- [ ] Failure tests
- [ ] Live demo

## Run it locally

You need Node.js 24, pnpm and Docker.

```bash
cp .env.example .env
pnpm install
pnpm start
```

Then open the demo at <http://localhost:3001>. The API is on port 3000 and the fake payment provider on port 4000. Run the tests with `pnpm test`.

To run it on a server, see [DEPLOY.md](DEPLOY.md).

## Note

This is a personal project. It uses a simulated payment provider and no real payments or customer data.

## Author

**Shreyash Kumar**, Software Engineer
[LinkedIn](https://linkedin.com/in/shreyash019) | [GitHub](https://github.com/Shreyash019)
