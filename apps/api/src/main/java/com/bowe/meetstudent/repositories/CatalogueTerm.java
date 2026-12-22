package com.bowe.meetstudent.repositories;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/** Literal name fragments plus curated aliases. Only fixed patterns are passed to regexp_like. */
public record CatalogueTerm(String text) {
    static final String FOLD_PREFIX = "translate(lower(trim(";
    static final String FOLD_SUFFIX = ")), 'àâäçéèêëîïôöùûüÿÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ', 'aaaceeeeiioouuuyaaaceeeeiioouuuy')";

    public CatalogueTerm {
        text = Normalizer.normalize(text == null ? "" : text.strip(), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
    }

    public String acronym() {
        return text.replaceAll("[.\\s‐‑–-]", "");
    }

    public List<String> schoolNames() {
        // Exact names only. V38 Campusen 15 has no code, V44 identifies it as ISI Dakar.
        return switch (acronym()) {
            case "isi", "institutsuperieurinformatique", "institutsuperieurd'informatique", "institutsuperieurd’informatique" ->
                    List.of("institut superieur informatique", "institut superieur d'informatique", "institut superieur d’informatique");
            case "ucad" -> List.of("universite cheikh anta diop", "universite cheikh anta diop de dakar");
            default -> List.of("");
        };
    }

    private static final String SOFTWARE = "genie logiciel|ingenierie logicielle|software engineering";
    private static final String TELECOM = "telecoms?|telecommunications?";
    private static final String COMPUTING = "informatiques?|teleinformatiques?|computer science|computing|" + SOFTWARE + "|" + TELECOM;

    public String topicPattern() {
        String terms = switch (text) {
            case "informatique", "computing", "computer science" -> COMPUTING;
            case "genie logiciel", "ingenierie logicielle", "software engineering" -> SOFTWARE;
            case "telecom", "telecoms", "telecommunication", "telecommunications" -> TELECOM;
            default -> "";
        };
        return terms.isEmpty() ? "" : "(^|[^a-z0-9])(" + terms + ")([^a-z0-9]|$)";
    }
}
