package kr.myworkspace.work;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

/**
 * 국가근로장학 학기별 근로 계획. 기간은 시작 주의 첫날~마지막 주의 끝날, 시급은 연도별, 시간은 0.5시간 단위다. vacationStart부터는
 * 방학으로 보고 월 상한에서 뺀다. 기간 뒤 날짜면 방학이 없는 계획이다.
 */
public record WorkPlans(@NotNull @Size(max = 20) List<@NotNull @Valid Plan> plans) {
  public record Plan(
      @NotBlank @Size(max = 64) String id,
      @NotBlank @Size(max = 20) String name,
      @NotNull LocalDate start,
      @NotNull LocalDate end,
      @NotNull LocalDate vacationStart,
      @NotNull @Size(min = 1, max = 2) Map<String, @NotNull Integer> hourlyWages,
      double totalHours,
      double semesterCap,
      @NotNull @Size(min = 1, max = 12) List<@NotNull @Valid Month> months,
      @NotNull @Size(max = 400) Map<String, @NotNull Double> hours) {}

  public record Month(
      @NotNull YearMonth month,
      @NotNull @Size(min = 7, max = 7) List<@NotNull Double> defaults,
      @NotNull @Size(min = 7, max = 7) List<@NotNull Double> vacationDefaults,
      @NotNull @Size(min = 6, max = 6) List<String> weekTags) {}
}
