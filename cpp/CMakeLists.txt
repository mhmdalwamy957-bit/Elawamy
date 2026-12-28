cmake_minimum_required(VERSION 3.20)
project(elawamy_realtime LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(Boost 1.81 REQUIRED COMPONENTS system json)
find_package(OpenSSL REQUIRED)
find_package(Threads REQUIRED)

add_executable(elawamy-realtime server.cpp)
target_link_libraries(elawamy-realtime PRIVATE Boost::system Boost::json OpenSSL::SSL OpenSSL::Crypto Threads::Threads)
target_compile_options(elawamy-realtime PRIVATE -Wall -Wextra -Wpedantic -Wconversion -Wshadow)
