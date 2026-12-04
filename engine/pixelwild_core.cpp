// Pixelwild native gameplay core. Compiled to WebAssembly for the browser.
// Seeded chunk generation supports an unbounded X/Z world with a fixed bedrock floor.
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
int pw_terrain_height(int x, int z);

double pw_seed_hash(int x, int z, int seed) {
  const double n = std::sin(x * 127.1 + z * 311.7 + seed * 0.017453292519943295) * 43758.5453;
  return n - std::floor(n);
}
int pw_seeded_terrain_height(int x, int z, int seed) {
  const double h = 8.0 + std::sin((x + seed % 97) * .075) * 2.2 +
    std::cos((z - seed % 89) * .071) * 2.0 +
    (pw_seed_hash(x, z, seed) - .5) * 2.0;
  return std::max(4, std::min(14, static_cast<int>(std::floor(h))));
}
int pw_seeded_generated_block(int x, int y, int z, int seed, double tree_chance, int trunk_height, int leaf_min, int leaf_max) {
  if (y < 0) return 6;
  if (y == 0) return 6;
  const int ground = pw_seeded_terrain_height(x, z, seed);
  if (y < ground) return y == ground - 1 ? 1 : (y >= ground - 4 ? 2 : 3);
  for (int tx = x - 2; tx <= x + 2; ++tx) {
    for (int tz = z - 2; tz <= z + 2; ++tz) {
      if (pw_seed_hash(tx * 7, tz * 11, seed) <= 1.0 - tree_chance) continue;
      const int tree_ground = pw_seeded_terrain_height(tx, tz, seed);
      if (tx == x && tz == z && y >= tree_ground && y < tree_ground + trunk_height) return 4;
      const int dy = y - tree_ground;
      const int dx = x - tx, dz = z - tz;
      if (dy >= leaf_min && dy <= leaf_max &&
          std::abs(dx) + std::abs(dz) + std::max(0, dy - 3) < 5) return 5;
    }
  }
  return 0;
}


int pw_generated_block(int x, int y, int z, int world_size, int depth, int tree_margin, double tree_chance, int trunk_height, int leaf_min, int leaf_max, int tree_safe_radius) {
  if (x < 0 || z < 0 || x >= world_size || z >= world_size || y < 0 || y >= depth) return 0;
  const int ground = pw_terrain_height(x, z);
  int base = 0;
  if (y < ground) base = (y == ground - 1) ? 1 : (y >= ground - 4 ? 2 : 3);
  bool own_tree = false;
  if (x >= tree_margin && z >= tree_margin && x < world_size - tree_margin && z < world_size - tree_margin &&
      hash_value(x * 7, z * 11) > 1.0 - tree_chance &&
      std::hypot(x - world_size / 2.0, z - world_size / 2.0) > tree_safe_radius) own_tree = true;
  if (own_tree && y >= ground && y < ground + trunk_height) return 4;
  if (base != 0) return base;
  for (int tx = std::max(tree_margin, x - 2); tx <= std::min(world_size - tree_margin - 1, x + 2); ++tx) {
    for (int tz = std::max(tree_margin, z - 2); tz <= std::min(world_size - tree_margin - 1, z + 2); ++tz) {
      if (hash_value(tx * 7, tz * 11) <= 1.0 - tree_chance || std::hypot(tx - world_size / 2.0, tz - world_size / 2.0) <= tree_safe_radius) continue;
      const int tree_ground = pw_terrain_height(tx, tz);
      const int dy = y - tree_ground;
      const int dx = x - tx, dz = z - tz;
      if (dy >= leaf_min && dy <= leaf_max && std::abs(dx) + std::abs(dz) + std::max(0, dy - 3) < 5) return 5;
    }
  }
  return 0;
}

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
