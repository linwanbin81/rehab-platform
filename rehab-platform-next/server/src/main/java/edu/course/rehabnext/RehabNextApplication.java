package edu.course.rehabnext;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.mongo.MongoAutoConfiguration;
import org.springframework.scheduling.annotation.EnableScheduling;

import java.sql.SQLException;

@SpringBootApplication(exclude = MongoAutoConfiguration.class)
@EnableScheduling
public class RehabNextApplication {
    public static void main(String[] args) throws SQLException {
        if (args.length > 0 && "--import-h2".equals(args[0])) {
            if (args.length != 2) throw new IllegalArgumentException("Usage: --import-h2 <H2 .mv.db file>");
            H2Import.run(args[1]);
            return;
        }
        SpringApplication.run(RehabNextApplication.class, args);
    }
}
