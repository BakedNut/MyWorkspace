package kr.myworkspace.work;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

/** 국가근로장학 학기별 근로 계획. 시간은 0.5시간 단위로 저장한다. */
public record WorkPlans(@NotNull @Size(max = 20) List<@NotNull @Valid Plan> plans) {
  public record Plan(
      @NotBlank @Size(max = 64) String id,
      @NotBlank @Size(max = 20) String name,
      int hourlyWage,
      double totalHours,
      double semesterCap,
      @NotNull @Size(min = 1, max = 12) List<@NotNull @Valid Month> months,
      @NotNull @Size(max = 400) Map<String, @NotNull Double> hours) {}

  public record Month(
      @NotNull YearMonth month,
      @NotNull String type,
      @NotNull @Size(min = 7, max = 7) List<@NotNull Double> defaults,
      @NotNull @Size(min = 6, max = 6) List<String> weekTags) {}
}
