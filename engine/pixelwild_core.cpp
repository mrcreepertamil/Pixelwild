// Pixelwild native gameplay core. Compiled to WebAssembly for the browser.
#include <cmath>
#include <algorithm>

namespace {
constexpr double PI = 3.14159265358979323846;
constexpr double DAY_TICKS = 24000.0;
constexpr double TICKS_PER_SECOND = 20.0;
double hash_value(double x, double z) {
  const double n = std::sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - std::floor(n);
}
}

extern "C" {
double pw_hash(double x, double z) { return hash_value(x, z); }

int pw_terrain_height(int x, int z) {
  const double h = 6.0 + std::sin(x * .22) * 1.4 +
    std::cos(z * .19) * 1.3 + (hash_value(x, z) - .5) * 2.0;
  return std::max(3, std::min(10, static_cast<int>(std::floor(h))));
}

double pw_move_x(double yaw, double forward, double strafe, double speed, double dt) {
  const double length = std::max(1.0, std::sqrt(forward * forward + strafe * strafe));
  return (-std::sin(yaw) * forward + std::cos(yaw) * strafe) * speed * dt / length;
}
double pw_move_z(double yaw, double forward, double strafe, double speed, double dt) {
  const double length = std::max(1.0, std::sqrt(forward * forward + strafe * strafe));
  return (-std::cos(yaw) * forward - std::sin(yaw) * strafe) * speed * dt / length;
}

double pw_vertical_velocity(double velocity, int grounded, int jump, int flying, int rise, double dt) {
  if (flying) return static_cast<double>(rise) * 5.2;
  if (jump && grounded) velocity = 8.2;
  return velocity - 22.0 * dt;
}

double pw_tick_day(double day_time, double dt) {
  day_time += dt * TICKS_PER_SECOND / DAY_TICKS;
  return day_time - std::floor(day_time);
}
}
