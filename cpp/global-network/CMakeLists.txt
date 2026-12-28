cmake_minimum_required(VERSION 3.16)
project(elawamy_global_network LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(elawamy_global_network_core core.cpp)
target_include_directories(elawamy_global_network_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(elawamy_global_network_core PRIVATE -Wall -Wextra -Wpedantic)

add_executable(elawamy_global_network_test test.cpp)
target_link_libraries(elawamy_global_network_test PRIVATE elawamy_global_network_core)

enable_testing()
add_test(NAME global_network_core COMMAND elawamy_global_network_test)
