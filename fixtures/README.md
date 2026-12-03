# Sample data

Everything in `sample/` is **made up** to exercise the pipeline's edge cases. It is not the case-study data pack, and results from it are not case-study results.

`dummy_month/` is a second made-up month in the shape of the Option A files: 26 requests with the same kinds of
mess (duplicate vendors, mixed date and money formats, missing limits and insurance, Spanish, injected orders).
`expected.csv` was written before the first run. `npm run test:dummy` compares against it without calling a model:
once with keyword rules alone, once with `stand_in_readings.json`, which was written by hand to show what the rules
decide when every message is read correctly. Neither run measures how well the model reads.
`npm run test:dummy -- --model` runs it once with the real model and saves the answers in `out/`.
