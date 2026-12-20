package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.dto.RecognitionDTO;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/** Reads imported evidence without exposing its source fields through the editable entity model. */
@Repository
@RequiredArgsConstructor
public class RecognitionRepository {
    private final JdbcClient jdbc;

    private static final String SCHOOL_MATCH = """
            and s.name = s.verified_name
            and lower(trim(coalesce(s.country, ''))) in ('sénégal', 'senegal', 'sn', '')
            """;
    private static final String PROGRAM_MATCH = SCHOOL_MATCH + """
            and p.name = p.verified_name and p.school_id = p.verified_school_id
            and p.level is not distinct from p.verified_level
            """;
    private static final String ACT = """
            select 'MESRI' as authority, h.kind, h.reference, h.source_url,
                   h.issued_year as starts_at, h.ends_year as ends_at,
                   concat_ws(chr(10), nullif(trim(h.scope), ''), nullif(trim(h.programs_covered), '')) as scope,
            """;
    private static final String PROGRAM_DECISION = """
            select case upper(a.code) when 'ANAQ' then 'ANAQ-Sup' else 'CAMES' end as authority,
                   case upper(a.code) when 'ANAQ' then 'ACCREDITATION' else 'RECOGNITION' end as kind,
                   pa.source_reference as reference, pa.source_url, pa.starts as starts_at, pa.ends as ends_at,
                   pa.source_name as scope, p.id as program_id, p.name as program_name
            from programs p
            join schools s on s.id = p.school_id
            join program_accreditations pa on pa.program_id = p.id
            join accreditations a on a.id = pa.accreditation_id
            where upper(a.code) in ('ANAQ', 'CAMES')
              and pa.starts = pa.verified_starts and pa.ends is not distinct from pa.verified_ends
            """ + PROGRAM_MATCH;
    private static final String DECISIONS = """
            select * from (
                %s
                union all
                %s
            ) decisions
            order by program_name nulls first, program_id,
                case when authority = 'MESRI' then 0 else 1 end, starts_at desc, authority, reference
            """;

    public List<RecognitionDTO> forSchool(int id) {
        var act = ACT + """
                       cast(null as integer) as program_id, cast(null as varchar) as program_name
                from school_habilitations h
                join schools s on s.id = h.school_id
                where s.id = :id
                """ + SCHOOL_MATCH;
        return jdbc.sql(DECISIONS.formatted(act, PROGRAM_DECISION + " and s.id = :id"))
                .param("id", id).query(RecognitionDTO.class).list();
    }

    public List<RecognitionDTO> forProgram(int id) {
        var act = ACT + """
                       p.id as program_id, p.name as program_name
                from school_habilitations h
                join schools s on s.id = h.school_id
                join school_habilitation_programs hp on hp.school_id = h.school_id and hp.reference = h.reference
                join programs p on p.id = hp.program_id and p.school_id = s.id
                where p.id = :id
                """ + PROGRAM_MATCH;
        return jdbc.sql(DECISIONS.formatted(act, PROGRAM_DECISION + " and p.id = :id"))
                .param("id", id).query(RecognitionDTO.class).list();
    }

    public Optional<String> schoolSource(int id) {
        return jdbc.sql("""
                select s.source_url from schools s
                where s.id = :id and s.source_url is not null
                """ + SCHOOL_MATCH).param("id", id).query(String.class).optional();
    }

    public Optional<String> programSource(int id) {
        return jdbc.sql("""
                select p.source_url from programs p join schools s on s.id = p.school_id
                where p.id = :id and p.source_url is not null
                """ + PROGRAM_MATCH).param("id", id).query(String.class).optional();
    }
}
