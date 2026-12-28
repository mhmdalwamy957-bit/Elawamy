#include "core.hpp"

#include <cassert>
#include <cmath>
#include <iostream>
#include <vector>

int main() {
  using namespace elawamy::network;

  assert(is_online(90000, 100000));
  assert(!is_online(0, 100000));
  assert(!is_online(0, 0));
  assert(!is_online(1, 200000));
  assert(!is_online(140000, 100000));
  assert(valid_coordinates(30.0, 31.0));
  assert(!valid_coordinates(91.0, 31.0));
  assert(!valid_coordinates(30.0, 181.0));
  assert(std::abs(coarse_coordinate(30.123) - 30.1) < 1e-9);
  assert(std::abs(coarse_coordinate(-30.16) - (-30.2)) < 1e-9);
  assert(valid_room_members({"creator", "member-1"}, "creator"));
  assert(!valid_room_members({"creator", "creator"}, "creator"));
  assert(!valid_room_members({"member-1"}, "creator"));
  assert(!valid_room_members({}, "creator"));
  assert(valid_call_pair("caller", "callee"));
  assert(!valid_call_pair("same", "same"));

  std::cout << "ElaWamy C++ global network core tests passed.\n";
  return 0;
}
