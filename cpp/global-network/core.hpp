#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace elawamy::network {

bool is_online(std::int64_t last_seen_ms,
               std::int64_t now_ms,
               std::int64_t online_window_ms = 100000,
               std::int64_t future_clock_tolerance_ms = 30000) noexcept;

bool valid_coordinates(double latitude, double longitude) noexcept;

// Returns a deliberately approximate coordinate rounded to one decimal degree.
double coarse_coordinate(double coordinate) noexcept;

bool valid_room_members(const std::vector<std::string>& member_ids,
                        const std::string& creator_id,
                        std::size_t maximum_members = 16) noexcept;

bool valid_call_pair(const std::string& caller_id,
                     const std::string& callee_id) noexcept;

}  // namespace elawamy::network
