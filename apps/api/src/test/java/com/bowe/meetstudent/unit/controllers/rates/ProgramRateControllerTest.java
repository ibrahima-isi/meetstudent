package com.bowe.meetstudent.unit.controllers.rates;

import com.bowe.meetstudent.controllers.rates.ProgramRateController;
import com.bowe.meetstudent.dto.ProgramRateDTO;
import com.bowe.meetstudent.entities.rates.ProgramRate;
import com.bowe.meetstudent.mappers.Mapper;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.ProgramRateService;
import com.bowe.meetstudent.services.ProgramService;
import com.bowe.meetstudent.services.RateService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@ExtendWith(MockitoExtension.class)
class ProgramRateControllerTest {

    @Mock
    private ProgramRateService service;

    @Mock
    private Mapper<ProgramRate, ProgramRateDTO> mapper;

    @Mock
    private ProgramService programService;

    @Mock
    private RateService ratings;

    @InjectMocks
    private ProgramRateController controller;

    @Test
    void create_shouldUseAuthenticatedUser_whenUserIdIsAbsent() {
        UserPrincipal principal = principal(7, "ROLE_EXPERT");
        var request = ProgramRateDTO.builder().note(4.0).programId(11).build();
        var rate = new ProgramRate();
        var response = ProgramRateDTO.builder().id(20).note(4.0).programId(11).userId(7).build();

        Mockito.when(ratings.rateProgram(7, request)).thenReturn(new RateService.Result<>(rate, true));
        Mockito.when(mapper.toDTO(rate)).thenReturn(response);

        var result = controller.create(principal, request);

        assertEquals(201, result.getStatusCode().value());
        assertEquals(response, result.getBody());
    }

    @Test
    void create_shouldReject_whenRequestedUserDiffersFromPrincipal() {
        UserPrincipal principal = principal(7, "ROLE_EXPERT");
        var request = ProgramRateDTO.builder().note(4.0).programId(11).userId(8).build();
        Mockito.when(ratings.rateProgram(7, request)).thenThrow(new AccessDeniedException("Forbidden"));

        assertThrows(AccessDeniedException.class, () -> controller.create(principal, request));
    }

    private UserPrincipal principal(Integer id, String role) {
        return UserPrincipal.builder()
                .id(id)
                .username("user@example.com")
                .authorities(List.of(new SimpleGrantedAuthority(role)))
                .build();
    }
}
