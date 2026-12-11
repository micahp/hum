# Comparison annotation guideline (v1.0)

You write or label short lyric-like texts that may contain a COMPARISON. The goal is to test whether a
program finds BOTH sides of a comparison and the link between them, not only a metaphor word.

Fields for each item:

| Field | Meaning |
|---|---|
| `kind` | one of: `literal_comparison` (same kind of thing compared literally: "my brother is taller than my dad", "Houston feels like Dallas in August"), `simile` (cross-domain with like / as ... as: "my pride is heavy like an anchor"), `metaphor` (cross-domain without like/as: copula "my heart is a jukebox", genitive "the river of time", verb "grief chewed through the week"), `extended_metaphor` (one mapping kept over 2 to 4 lines), `cultural_reference` (the vehicle is a named person, team, place, work or event whose known trait is borrowed: "I move like Hakeem in the post"), `nonsensical` (grammatically a comparison, but no shared trait or sensible link: "my rent is a purple Tuesday of spoons"), `no_comparison` (no comparison at all) |
| `tenor` | the thing being described, as the head word(s) from the text, lowercase ("pride", "my city" -> "city"). null for `no_comparison` |
| `vehicle` | the thing it is compared to, head word(s) from the text, lowercase ("anchor", "hakeem"). null for `no_comparison` |
| `ground` | the shared trait if the text STATES it (a word from the text: "heavy" in "heavy like an anchor"), else null |
| `ground_implied` | the shared trait in 1 to 3 words if it is not stated ("weighs you down"), else null. null for `nonsensical` |
| `target_domain` | the tenor's domain, one label from domains.json `target_domains`, or `OTHER:<label>` |
| `source_domain` | the vehicle's domain, one label from domains.json `source_domains`, or `OTHER:<label>`. For `literal_comparison`, the vehicle's own domain (often the same kind as the tenor) |
| `cultural_referent` | for `cultural_reference`: the named referent and the trait borrowed, e.g. "Hakeem Olajuwon: footwork". Else null |
| `lines` | for `extended_metaphor`: the number of lines that carry the mapping |

Rules:
- One main comparison per item. If a text has two, label the first.
- Head words only: "the old oak tree" -> "tree" (keep a name whole: "hakeem olajuwon" -> "hakeem olajuwon").
- Do not quote or adapt real song lyrics. Write original text.
- `nonsensical` items must still look like comparisons on the surface.
