package edu.course.rehabnext;

import javax.imageio.ImageIO;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.Comparator;
import java.util.Optional;

import static edu.course.rehabnext.Observation.*;

final class SkeletonPreview {
    private static final int WIDTH = 480, HEIGHT = 270;
    private static final int[][] BONES = {{11,12},{11,13},{13,15},{12,14},{14,16},{11,23},{12,24},{23,24},
            {23,25},{25,27},{24,26},{26,28}};
    record Image(double seconds, byte[] png) {}

    static Optional<Image> create(Capture capture, Result result) {
        double sampleTime = result.repetitions().isEmpty() ? result.duration() / 2 :
                (result.repetitions().get(0).start() + result.repetitions().get(0).end()) / 2;
        return capture.frames().stream()
                .filter(frame -> frame.poses() == 1 && frame.points().size() == 33)
                .filter(frame -> java.util.Arrays.stream(BONES)
                        .anyMatch(bone -> visible(frame.points().get(bone[0])) && visible(frame.points().get(bone[1]))))
                .min(Comparator.comparingDouble(frame -> Math.abs(frame.time() - sampleTime)))
                .map(frame -> new Image(frame.time(), draw(frame)));
    }

    private static boolean visible(Point point) {
        return point.visibility() >= .65 && (point.presence() == null || point.presence() >= .65)
                && point.x() >= 0 && point.x() <= 1 && point.y() >= 0 && point.y() <= 1;
    }

    private static byte[] draw(Frame frame) {
        var image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        var canvas = image.createGraphics();
        try {
            canvas.setColor(new Color(21, 42, 40));
            canvas.fillRect(0, 0, WIDTH, HEIGHT);
            canvas.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            canvas.setColor(new Color(122, 255, 202));
            canvas.setStroke(new BasicStroke(3, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            double scale = Math.min((WIDTH - 24.0) / frame.width(), (HEIGHT - 24.0) / frame.height());
            double width = scale * frame.width(), height = scale * frame.height();
            double left = (WIDTH - width) / 2, top = (HEIGHT - height) / 2;
            for (var bone : BONES) {
                var a = frame.points().get(bone[0]);
                var b = frame.points().get(bone[1]);
                if (visible(a) && visible(b)) canvas.drawLine((int) (left + a.x() * width), (int) (top + a.y() * height),
                        (int) (left + b.x() * width), (int) (top + b.y() * height));
            }
        } finally {
            canvas.dispose();
        }
        try (var output = new ByteArrayOutputStream()) {
            if (!ImageIO.write(image, "png", output)) throw new IOException("PNG encoder is unavailable");
            return output.toByteArray();
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }
}
