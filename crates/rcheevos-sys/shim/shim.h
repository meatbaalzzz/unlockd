/* Flat C API over rcheevos for Unlockd.
 *
 * Every type that crosses to Rust is declared here, so an rcheevos update that
 * changes its own structs cannot corrupt the bindings. Clients are casual only:
 * hardcore is turned off at creation and nothing here can turn it on. */
#ifndef UNLOCKD_RCHEEVOS_SHIM_H
#define UNLOCKD_RCHEEVOS_SHIM_H

#include <stddef.h>
#include <stdint.h>

enum {
    UNL_OK = 0,
    UNL_NETWORK = 1,
    UNL_AUTH = 2,
    UNL_NOT_FOUND = 3,
    UNL_SERVER = 4,
    UNL_ABORTED = 5,
    UNL_WRONG_CONSOLE = 6 /* the set is for another console than the port */
};

enum {
    UNL_EVENT_UNLOCKED = 1,
    UNL_EVENT_COMPLETED = 2,
    UNL_EVENT_REFUSED = 3, /* the server will not take an unlock */
    /* Everything but the final trigger of an achievement is met: it can be earned right now. */
    UNL_EVENT_CHALLENGE_SHOWN = 4,
    UNL_EVENT_CHALLENGE_HIDDEN = 5 /* failed, over or earned */
};

enum { UNL_DONE_LOGIN = 1, UNL_DONE_LOAD = 2 };

/* Not an HTTP status: tells rcheevos that no answer arrived and it may retry. */
#define UNL_STATUS_NO_RESPONSE (-2)
/* Not an HTTP status: tells rcheevos to give up on the request. */
#define UNL_STATUS_CANCELLED (-1)

typedef struct unl_client unl_client;
typedef struct unl_request unl_request;

/* Display data only, never trigger logic. Pointers live as long as the callback. */
typedef struct unl_achievement {
    uint32_t id;
    uint32_t points;
    uint32_t type; /* 0 standard, 1 missable, 2 progression, 3 win */
    float rarity;
    int64_t unlock_time; /* seconds since the epoch, 0 when unknown */
    const char *title;
    const char *description;
    const char *badge_url;
    const char *badge_locked_url;
} unl_achievement;

typedef struct unl_user {
    const char *username;
    const char *display_name;
    const char *token;
    const char *avatar_url;
    uint32_t score;
    uint32_t score_softcore;
} unl_user;

typedef struct unl_game {
    uint32_t id;
    const char *title;
    const char *icon_url;
} unl_game;

/* Messages are fixed text of ours, never something the server sent. */
typedef struct unl_callbacks {
    uint32_t (*read_memory)(void *ud, uint32_t address, uint8_t *buffer, uint32_t size);
    /* `reply` must be handed back to unl_client_reply exactly once. */
    void (*request)(void *ud, const char *url, const char *body, const char *content_type, void *reply);
    /* `achievement` is set for UNLOCKED and the CHALLENGE events, `message` for REFUSED. */
    void (*event)(void *ud, int event, const unl_achievement *achievement, const char *message);
    void (*done)(void *ud, int what, int result, const char *message);
} unl_callbacks;

unl_client *unl_client_new(const char *host, const unl_callbacks *callbacks, void *ud);
void unl_client_free(unl_client *client);
void unl_client_login(unl_client *client, const char *username, const char *token);
/* Turns down sets for a console with another memory layout than `console_id`. */
void unl_client_load(unl_client *client, const char *hash, uint32_t console_id);
/* `body[length]` must be 0. Returns non-zero when this answer settled an unlock: the server has
 * it or refused it. Otherwise rcheevos sends the unlock again, now or later. */
int unl_client_reply(void *reply, int status, const char *body, size_t length);
void unl_client_frame(unl_client *client);
void unl_client_idle(unl_client *client);
void unl_client_reset(unl_client *client);
int unl_client_hardcore(const unl_client *client);
/* Returns 0 when no game is loaded. */
int unl_client_game(const unl_client *client, unl_game *game);
void unl_client_summary(const unl_client *client, uint32_t *total, uint32_t *unlocked, uint32_t *unsupported);

size_t unl_user_agent(char *buffer, size_t size);
/* Achievements from this id up are notices injected by the server, not achievements. */
uint32_t unl_first_notice_id(void);

/* Requests that do not need a client. Return NULL if they cannot be built. */
unl_request *unl_request_login(const char *host, const char *username, const char *password, const char *token);
unl_request *unl_request_resolve_hash(const char *host, const char *hash);
unl_request *unl_request_game_sets(const char *host, const char *username, const char *token, uint32_t game_id);
unl_request *unl_request_unlocks(const char *host, const char *username, const char *token, uint32_t game_id);
const char *unl_request_url(const unl_request *request);
const char *unl_request_body(const unl_request *request);
const char *unl_request_content_type(const unl_request *request);
void unl_request_free(unl_request *request);

/* Parsers return a UNL_ result and fill `error` when it is not UNL_OK. `body[length]` must be 0. */
int unl_parse_login(int status, const char *body, size_t length, void *ud,
                    void (*on_user)(void *ud, const unl_user *user), char *error, size_t error_size);
int unl_parse_resolve_hash(int status, const char *body, size_t length, uint32_t *game_id, char *error,
                           size_t error_size);
int unl_parse_game_sets(int status, const char *body, size_t length, void *ud,
                        void (*on_game)(void *ud, const unl_game *game),
                        void (*on_achievement)(void *ud, const unl_achievement *achievement), char *error,
                        size_t error_size);
int unl_parse_unlocks(int status, const char *body, size_t length, void *ud,
                      void (*on_id)(void *ud, uint32_t achievement_id), char *error, size_t error_size);

/* Returns non-zero on success. */
int unl_hash_file(uint32_t console_id, const char *path, char hash[33], char *error, size_t error_size);
/* Returns 0 when the file does not point to a single console. */
uint32_t unl_guess_console(const char *path);

#endif
