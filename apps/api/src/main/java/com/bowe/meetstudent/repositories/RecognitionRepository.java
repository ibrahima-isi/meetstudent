package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.School;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

/** Read-only native projection for institutional acts and program history. */
public interface RecognitionRepository extends Repository<School, Integer> {
    record Decision(String authority, String kind, String reference, String sourceUrl,
                    Integer startsAt, Integer endsAt, String scope, Integer programId, String programName) {}

    String SCHOOL_MATCH = """
            and s.name = s.verified_name
            and lower(trim(coalesce(s.country, ''))) in ('sénégal', 'senegal', 'sn', '')
            """;
    String PROGRAM_MATCH = SCHOOL_MATCH + """
            and p.name = p.verified_name and p.school_id = p.verified_school_id
            and p.level is not distinct from p.verified_level
            """;
    String ACT = """
            select 'MESRI' as authority, h.kind, h.reference, h.source_url,
                   h.issued_year as starts_at, h.ends_year as ends_at,
                   concat_ws(chr(10), nullif(trim(h.scope), ''), nullif(trim(h.programs_covered), '')) as scope,
            """;
    String PROGRAM_DECISION = """
            select case d.authority when 'ANAQ' then 'ANAQ-Sup' else 'CAMES' end as authority,
                   case when d.refused then 'REFUSAL' when d.authority='ANAQ' then 'ACCREDITATION'
                        else 'RECOGNITION' end as kind,
                   d.reference, d.source_url, d.issued_year, d.ends_year, d.scope, p.id, p.name
            from programs p
            join schools s on s.id = p.school_id
            join program_decisions d on d.program_id = p.id
            where not exists (
                select 1 from program_accreditations pa
                join accreditations a on a.id = pa.accreditation_id
                where pa.program_id = p.id and upper(a.code) = d.authority
                  and pa.source_reference = d.reference
                  and (pa.starts is distinct from d.issued_year or pa.ends is distinct from d.ends_year
                       or pa.source_url is distinct from d.source_url)
            )
            """ + PROGRAM_MATCH;
    String ORDER = """
            ) decisions
            order by program_name nulls first, program_id,
                case when authority = 'MESRI' then 0 else 1 end, starts_at desc, authority, reference
            """;
    String SCHOOL_DECISIONS = "select * from (" + ACT + """
                   cast(null as integer) as program_id, cast(null as varchar) as program_name
            from school_habilitations h
            join schools s on s.id = h.school_id
            where s.id = :id
            """ + SCHOOL_MATCH + " union all " + PROGRAM_DECISION + " and s.id = :id " + ORDER;
    String PROGRAM_DECISIONS = "select * from (" + ACT + """
                   p.id as program_id, p.name as program_name
            from school_habilitations h
            join schools s on s.id = h.school_id
            join school_habilitation_programs hp on hp.school_id = h.school_id and hp.reference = h.reference
            join programs p on p.id = hp.program_id and p.school_id = s.id
            where p.id = :id
            """ + PROGRAM_MATCH + " union all " + PROGRAM_DECISION + " and p.id = :id " + ORDER;

    @Query(value = SCHOOL_DECISIONS, nativeQuery = true)
    List<Decision> forSchool(@Param("id") int id);

    @Query(value = PROGRAM_DECISIONS, nativeQuery = true)
    List<Decision> forProgram(@Param("id") int id);

    @Query(value = """
            select s.source_url from schools s
            where s.id = :id and s.source_url is not null
            """ + SCHOOL_MATCH, nativeQuery = true)
    Optional<String> schoolSource(@Param("id") int id);

    @Query(value = """
            select p.source_url from programs p join schools s on s.id = p.school_id
            where p.id = :id and p.source_url is not null
            """ + PROGRAM_MATCH, nativeQuery = true)
    Optional<String> programSource(@Param("id") int id);
}
