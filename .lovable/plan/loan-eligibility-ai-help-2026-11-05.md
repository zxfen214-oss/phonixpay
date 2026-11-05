# Loan Eligibility AI Help

## What will change
- Add an “Ask about my loan” chat panel to the Loans page with a few suggested questions, loading/error states, and follow-up questions.
- Use AI Gateway to explain the member’s current credit score, eligible amount, available limit, outstanding loans, and flexible repayment options in plain language.
- Keep lending decisions and amounts grounded in the existing loan calculation; the AI explains available options and cannot approve, change, or promise a loan.
- Keep the conversation transient in the page; do not add stored chat history or new profile data.

## Technical details
- Add a server-side Edge Function that obtains the member’s loan snapshot and outstanding loans from the existing data source, validates the question, and calls AI Gateway with only the needed loan facts.
- Connect the Loans page to that function; never send secrets or trust client-supplied eligibility figures.
- Validate the existing app identity pattern before exposing a member’s financial details, and handle Gateway failures without automatic duplicate generation.
- Verify the function and Loans page behavior, then check the latest preview build and runtime diagnostics.
