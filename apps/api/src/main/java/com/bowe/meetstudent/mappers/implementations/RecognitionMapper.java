package com.bowe.meetstudent.mappers.implementations;

import com.bowe.meetstudent.dto.RecognitionDTO;
import com.bowe.meetstudent.repositories.RecognitionRepository.Decision;
import org.springframework.stereotype.Component;

@Component
public class RecognitionMapper {
    public RecognitionDTO toDTO(Decision decision) {
        return new RecognitionDTO(decision.authority(), decision.kind(), decision.reference(),
                decision.sourceUrl(), decision.startsAt(), decision.endsAt(), decision.scope(),
                decision.programId(), decision.programName());
    }
}
