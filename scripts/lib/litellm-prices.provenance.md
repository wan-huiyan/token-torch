# litellm-prices.json — provenance

- **Source:** https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json
- **Fetched:** 2026-06-01
- **Method:** urllib download (certifi CA bundle), then extracted only bare `claude-*` keys with `litellm_provider === "anthropic"`.
- **Fields kept (per-TOKEN):** input_cost_per_token, output_cost_per_token, cache_creation_input_token_cost, cache_read_input_token_cost.
- **Conversion:** pricing.ts multiplies each by 1e6 (-> $/MTok) and round2()s. As of fetch, derived rates match the hardcoded MODEL_RATES exactly; pricing.ts keeps the hardcoded literal as a drift-guarded fallback.

## Licence of the source

LiteLLM is MIT licensed outside its `enterprise/` folder, and the price file is outside it. This notice
covers `litellm-prices.json` and `litellm-prices.fixture.json`.

> MIT License
>
> Copyright (c) 2023 Berri AI
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
