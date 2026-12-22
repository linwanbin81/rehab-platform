package edu.course.rehabnext;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:secure_login_test;DB_CLOSE_DELAY=-1")
@AutoConfigureMockMvc
class SecureLoginHttpTest {
    @Autowired MockMvc browser;

    @Test
    void fiveFailuresCoolDownTheNormalizedAccountAndLeaveAnotherAccountAvailable() throws Exception {
        for (int attempt = 0; attempt < 5; attempt++) {
            login(attempt % 2 == 0 ? " trainee2 " : "TRAINEE2", "wrong")
                    .andExpect(status().isUnauthorized());
        }

        login("trainee2", "Demo123!")
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.token").doesNotExist());
        login("trainee", "Demo123!")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actor.role").value("TRAINEE"));
    }

    private org.springframework.test.web.servlet.ResultActions login(String name, String password) throws Exception {
        return browser.perform(post("/api/v1/workspace/login").contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"username":"%s","password":"%s"}
                        """.formatted(name, password)));
    }
}
