#include "core.hpp"

#include <cmath>
#include <unordered_set>

namespace elawamy::network {

bool is_online(std::int64_t last_seen_ms,
               std::int64_t now_ms,
               std::int64_t online_window_ms,
               std::int64_t future_clock_tolerance_ms) noexcept {
  if (last_seen_ms <= 0 || online_window_ms < 0 || future_clock_tolerance_ms < 0) {
    return false;
  }
  if (last_seen_ms > now_ms + future_clock_tolerance_ms) return false;
  return now_ms - last_seen_ms <= online_window_ms;
}

bool valid_coordinates(double latitude, double longitude) noexcept {
  return std::isfinite(latitude) && std::isfinite(longitude)
      && latitude >= -90.0 && latitude <= 90.0
      && longitude >= -180.0 && longitude <= 180.0;
}

double coarse_coordinate(double coordinate) noexcept {
  if (!std::isfinite(coordinate)) return 0.0;
  return std::round(coordinate * 10.0) / 10.0;
}

bool valid_room_members(const std::vector<std::string>& member_ids,
                        const std::string& creator_id,
                        std::size_t maximum_members) noexcept {
  if (creator_id.empty() || member_ids.empty() || member_ids.size() > maximum_members) {
    return false;
  }
  std::unordered_set<std::string> unique;
  for (const auto& member : member_ids) {
    if (member.empty() || !unique.insert(member).second) return false;
  }
  return unique.find(creator_id) != unique.end();
}

bool valid_call_pair(const std::string& caller_id,
                     const std::string& callee_id) noexcept {
  return !caller_id.empty() && !callee_id.empty() && caller_id != callee_id;
}

}  // namespace elawamy::network
