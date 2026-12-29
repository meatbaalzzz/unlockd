/* Checks the writer against docs/CONTRACT.md by reading its file back. Compiled as C99 and
 * as C++17 by crates/unlockd-engine/tests/sdk.rs. Needs an empty UNLOCKD_RUNTIME_DIR.
 *
 * SPDX-License-Identifier: MIT */
#define UNLOCKD_PORT_IMPLEMENTATION
#include "../unlockd_port.h"

#include <dirent.h>

#define CHECK(x) \
    do { \
        if (!(x)) { \
            fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #x); \
            exit(1); \
        } \
    } while (0)

static uint8_t ram[100], save[30];
static char dir[4096];

/* Counts the files published and writes the path of the last one. */
static int published(char *path, size_t size)
{
    int count = 0;
    struct dirent *e;
    DIR *d = opendir(dir);
    if (!d)
        return 0;
    while ((e = readdir(d)) != NULL) {
        if (e->d_name[0] == '.')
            continue;
        ++count;
        CHECK(strlen(dir) + strlen(e->d_name) + 2 <= size);
        strcpy(path, dir);
        strcat(path, "/");
        strcat(path, e->d_name);
    }
    closedir(d);
    return count;
}

static uint32_t word(const uint8_t *file, size_t at)
{
    uint32_t v;
    memcpy(&v, file + at, 4);
    return v;
}

int main(void)
{
    unlockd_port_region regions[2];
    unlockd_port_config good, c;
    unlockd_port *port;
    struct stat st;
    char path[8192];
    uint8_t *file;
    const uint8_t *slot;
    uint32_t one = 1, i;
    int fd;

    CHECK(getenv("UNLOCKD_RUNTIME_DIR") != NULL);
    snprintf(dir, sizeof(dir), "%s/ports", getenv("UNLOCKD_RUNTIME_DIR"));

    unlockd_port_publish(NULL);
    unlockd_port_notify_reset(NULL);
    unlockd_port_close(NULL);
    CHECK(!unlockd_port_attached(NULL));
    CHECK(!unlockd_port_open(NULL));

    regions[0].ra_address = 0;
    regions[0].size = sizeof(ram);
    regions[0].data = ram;
    regions[1].ra_address = 0x20000;
    regions[1].size = sizeof(save);
    regions[1].data = save;
    memset(&good, 0, sizeof(good));
    good.console_id = 3;
    good.port_id = "sdk-test";
    /* 62 bytes and then a two-byte character that does not fit. */
    good.port_name = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\xc3\xb1z";
    good.port_version = "1.0";
    good.rom_hash = "0123456789ABCDEF0123456789abcdef";
    good.regions = regions;
    good.region_count = 2;

#define REJECTS(change) \
    c = good; \
    change; \
    CHECK(!unlockd_port_open(&c)); \
    CHECK(strcmp(unlockd_port_error(), "no error") != 0)
    REJECTS(c.console_id = 0);
    REJECTS(c.console_id = 256);
    REJECTS(c.port_id = NULL);
    REJECTS(c.port_id = "");
    REJECTS(c.port_id = "Not A Slug");
    REJECTS(c.regions = NULL);
    REJECTS(c.region_count = 0);
    REJECTS(c.region_count = 9);
    REJECTS(c.slot_count = 1);
    REJECTS(c.slot_count = 17);
    regions[1].size = 0xFFFFFFFFu;
    REJECTS((void)0);
    regions[1].ra_address = 0;
    REJECTS((void)0);
    regions[1].size = 0;
    REJECTS((void)0);
    regions[1].size = sizeof(save);
    regions[1].ra_address = 0x20000;
    CHECK(published(path, sizeof(path)) == 0);

    port = unlockd_port_open(&good);
    CHECK(port != NULL);
    CHECK(published(path, sizeof(path)) == 1);
    CHECK(strcmp(path + strlen(path) - 4, ".umc") == 0);
    CHECK(stat(path, &st) == 0 && (st.st_mode & 0777) == 0600);
    CHECK(stat(dir, &st) == 0 && (st.st_mode & 0777) == 0700);
    fd = open(path, O_RDWR);
    CHECK(fd >= 0);
    CHECK(flock(fd, LOCK_SH | LOCK_NB) != 0);
    CHECK(fstat(fd, &st) == 0);
    file = (uint8_t *)mmap(NULL, (size_t)st.st_size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    CHECK(file != MAP_FAILED);

    CHECK(memcmp(file, "UNLOCKD", 8) == 0);
    CHECK(word(file, 8) == 1 && word(file, 12) == 512);
    CHECK(word(file, 16) == 512 + 8 * (64 + 128 + 64));
    CHECK(word(file, 16) == (uint32_t)st.st_size);
    CHECK(word(file, 20) == (uint32_t)getpid());
    CHECK(word(file, 24) == 3 && word(file, 28) == 2 && word(file, 32) == 8);
    CHECK(word(file, 36) == 256 && word(file, 40) == 512 && word(file, 44) == 0);
    CHECK(strcmp((char *)file + 48, "0123456789abcdef0123456789abcdef") == 0);
    CHECK(strcmp((char *)file + 88, "sdk-test") == 0);
    CHECK(strlen((char *)file + 152) == 62);
    CHECK(strcmp((char *)file + 216, "1.0") == 0);
    CHECK(word(file, 256) == 0 && word(file, 260) == 100 && word(file, 264) == 64);
    CHECK(word(file, 272) == 0x20000 && word(file, 276) == 30 && word(file, 280) == 192);

    /* Nobody reading: only the counter moves, and the slots take no memory. */
    ram[0] = 1;
    unlockd_port_publish(port);
    CHECK(word(file, 384) == 1);
    CHECK(word(file, 512 + 256) == 0 && word(file, 512 + 256 + 4) == 0 && file[512 + 256 + 64] == 0);

    memcpy(file + 388, &one, 4);
    CHECK(unlockd_port_attached(port));
    ram[99] = 7;
    save[29] = 9;
    unlockd_port_publish(port);
    slot = file + 512 + 2 * 256;
    CHECK(word(file, 384) == 2 && word(slot, 0) == 2 && word(slot, 4) == 2);
    CHECK(memcmp(slot + 64, ram, sizeof(ram)) == 0);
    CHECK(memcmp(slot + 192, save, sizeof(save)) == 0);

    unlockd_port_notify_reset(port);
    CHECK(word(file, 392) == 1);

    /* The counter wraps through 0. */
    port->frame = 0xFFFFFFFEu;
    for (i = 0xFFFFFFFFu; i != 3; ++i) {
        unlockd_port_publish(port);
        CHECK(word(file, 384) == i);
        CHECK(word(file, 512 + (i % 8) * 256 + 4) == i);
    }

    /* Garbage in the shared header must not steer the writer. */
    memset(file + 28, 0xFF, 12);
    memset(file + 256, 0xFF, 128);
    unlockd_port_publish(port);

    unlockd_port_close(port);
    CHECK(word(file, 396) == 1);
    CHECK(flock(fd, LOCK_SH | LOCK_NB) == 0);
    CHECK(published(path, sizeof(path)) == 0);

    CHECK(unsetenv("UNLOCKD_RUNTIME_DIR") == 0 && unsetenv("XDG_RUNTIME_DIR") == 0);
    CHECK(!unlockd_port_open(&good));
    return 0;
}
