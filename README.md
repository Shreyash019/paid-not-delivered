# Paid but Not Delivered

**Finds customers who paid but never got what they bought, and safely fixes it.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/demo-dark.png">
  <img src=".github/images/demo-light.png" alt="The demo page: six purchases in a table. Four are done or repaired. Two need a refund, with the reason and the next step.">
</picture>

## The problem

A student pays ₹5,000 for a course. The payment succeeds, and the payment company sends a message to the shop: "money taken". But the message never arrives. The server was restarting, or the network failed for a moment.

Now the money is gone and the course is still locked. The shop doesn't know, because from its side nothing happened. It finds out when an angry customer writes to support, and someone has to search through payments and orders by hand.

Any shop that takes online payments can have this problem.

## What we built

A small course shop, a fake payment company that can fail on purpose, and between them the main part: a system that keeps asking one question.

> **Did every customer get what they paid for?**

Every five minutes, unless set otherwise, it asks the payment company which payments really happened. Then it compares three things:

| | Question |
|---|---|
| **Payment** | Did the customer pay, and how much? |
| **Order** | What did they buy, and at what price? |
| **Access** | Did the course open? |

If they don't match, there are two ways forward:

- **Clearly safe:** the system repairs it by itself. The course opens, and the next check confirms the repair.
- **Unclear:** it changes nothing and sends the case to support, with the reason.

## What it solves

| What goes wrong | What happens |
|---|---|
| The payment message is lost | The next check finds the payment and opens the course |
| The same message arrives five times | It counts once, and the course opens once |
| Messages arrive in the wrong order | The result is still right |
| The customer pays twice | The course never opens twice, and support is told to refund the extra payment |
| The customer pays the wrong amount | The course stays locked, and support is told to refund the payment |
| The payment company can't be reached | Nothing is guessed. A later check tries again |
| The check itself stops working | An alarm shows it, because a silent checker looks just like a healthy one |

## How it helps

- **Customers** get their course without having to complain first.
- **Support** sees only the cases that need a decision, each with a reason and a history.
- **The business** learns about lost payments within minutes, not from complaints.

## The rules it never breaks

1. **A course opens only for one payment of exactly the right price.** Payments are never added together or guessed.
2. **One order opens a course only once,** even if many messages and checks arrive at the same moment.
3. **No answer doesn't mean "not paid".** If the payment company is silent, the system waits instead of deciding.
4. **Money decisions belong to people.** It never sends a refund or takes a course away by itself.
5. **Every repair leaves a record** of what changed and why.

The tests lose, repeat and mix up messages at random, and run many repairs at the same moment. In the end, every valid payment must have opened its course exactly once.

## Try it

The demo page lets you cause each problem yourself and watch what happens. You need Node.js 24, pnpm and Docker.

```bash
cp .env.example .env
pnpm install
pnpm start
```

Open <http://localhost:3001>, then:

1. Click **Lost message**. You have paid, but the course is locked.
2. Wait five seconds and click **Run check**. The course opens.
3. Click **Pay twice**, wait again and run the check. This time support is asked to make a refund.

Run the tests with `pnpm test`.

## What works today

- [x] Orders, payments and course access
- [x] Payment messages, with protection against duplicates
- [x] Regular checks that compare payments, orders and access
- [x] Safe repairs, and a list of cases for support
- [x] Tests with random failures
- [x] Demo page
- [x] Monitoring, with an alarm when the checks stop
- [ ] Live demo
- [ ] Load test results

**Not included:** the system tells support that a refund is needed, but doesn't send it. Support reads and closes cases through an API; there is no support screen yet. The payment company is simulated, so there are no real payments and no customer data.

## Author

This is a personal project by **Shreyash Kumar**, Software Engineer.
[LinkedIn](https://linkedin.com/in/shreyash019) | [GitHub](https://github.com/Shreyash019)
