# Data problems found (23)

Row 0 means the whole file. Row numbers count the header as row 1.

| File | Row | Field | Raw value | Problem | What we did |
|---|---|---|---|---|---|
| associations.csv | 4 | manager_limit | N/A | value missing | kept NULL; spending decisions go to human review |
| associations.csv | 6 | manager_limit |  | value missing | kept NULL; spending decisions go to human review |
| estimates.csv | 8 | amount | TBD | value missing | kept NULL; approval goes to human review |
| requests.csv | 7 | association_code |  | value missing | kept NULL; engine tries to infer it from the street |
| requests.csv | 13 | address |  | value missing | kept NULL |
| requests.csv | 17 | association_code | MC-6 | association code not in canonical form | normalized to MC-06 |
| requests.csv | 19 | address |  | value missing | kept NULL |
| requests.csv | 19 | association_code |  | value missing | kept NULL; engine tries to infer it from the street |
| requests.csv | 23 | association_code |  | value missing | kept NULL; engine tries to infer it from the street |
| requests.csv | 24 | address | 47 Mesa Crest Way | address is in MC-06 but the record says CO-02 | both kept; flagged for a person, with no vendor or approval until confirmed |
| requests.csv | 30 | received | 11/10/2026 14:22 | month/day reading is after the processing date | read as 2026-10-11; flagged |
| vendors.csv | 0 | header | vendor_id | columns not used by the model | preserved in the raw JSON where the table has one |
| vendors.csv | 2 | vendor_name | Aqua Pro Plumbing / AquaPro Plumbing Inc. | duplicate vendor records (rows 2, 3) | merged into "AquaPro Plumbing Inc."; trades and cities combined |
| vendors.csv | 4 | insurance_expiration | 2026-10-15 | insurance for "Rapid Rooter" expired before 2026-11-01 | kept; vendor is not eligible |
| vendors.csv | 5 | vendor_name | Bright Spark Electric / Bright Spark Electric | duplicate vendor records (rows 5, 15) | merged into "Bright Spark Electric"; trades and cities combined |
| vendors.csv | 7 | vendor_name | Greenline Landscaping / Green Line Landscape Co | similar vendor names | kept as separate companies (not enough evidence they are one) |
| vendors.csv | 8 | cities | All Orange County | county-wide coverage statement | treated as serving every association city |
| vendors.csv | 10 | cities | All Orange County | county-wide coverage statement | treated as serving every association city |
| vendors.csv | 10 | insurance_expiration |  | no insurance date for "Pacific Gate & Access" | kept as missing; vendor is not eligible |
| vendors.csv | 11 | cities | All Orange County | county-wide coverage statement | treated as serving every association city |
| vendors.csv | 11 | vendor_name | Orange County Pest Pros / OC Pest Pros | duplicate vendor records (rows 11, 12) | merged into "Orange County Pest Pros"; trades and cities combined |
| vendors.csv | 12 | cities | All OC | county-wide coverage statement | treated as serving every association city |
| vendors.csv | 14 | cities | All Orange County | county-wide coverage statement | treated as serving every association city |
