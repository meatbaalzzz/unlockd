//! Raw bindings to the Unlockd rcheevos shim. See `shim/shim.h` for the contract.
//!
//! Clients are casual only: the shim turns hardcore off and exposes no way back.

#![allow(non_camel_case_types)]

use std::ffi::{c_char, c_int, c_void};

pub const UNL_OK: c_int = 0;
pub const UNL_NETWORK: c_int = 1;
pub const UNL_AUTH: c_int = 2;
pub const UNL_NOT_FOUND: c_int = 3;
pub const UNL_SERVER: c_int = 4;
pub const UNL_ABORTED: c_int = 5;
pub const UNL_WRONG_CONSOLE: c_int = 6;

pub const UNL_EVENT_UNLOCKED: c_int = 1;
pub const UNL_EVENT_COMPLETED: c_int = 2;
pub const UNL_EVENT_REFUSED: c_int = 3;
pub const UNL_EVENT_CHALLENGE_SHOWN: c_int = 4;
pub const UNL_EVENT_CHALLENGE_HIDDEN: c_int = 5;

pub const UNL_DONE_LOGIN: c_int = 1;
pub const UNL_DONE_LOAD: c_int = 2;

pub const UNL_STATUS_NO_RESPONSE: c_int = -2;
pub const UNL_STATUS_CANCELLED: c_int = -1;

#[repr(C)]
pub struct unl_client {
    _opaque: [u8; 0],
}

#[repr(C)]
pub struct unl_request {
    _opaque: [u8; 0],
}

#[repr(C)]
pub struct unl_achievement {
    pub id: u32,
    pub points: u32,
    pub kind: u32,
    pub rarity: f32,
    pub unlock_time: i64,
    pub title: *const c_char,
    pub description: *const c_char,
    pub badge_url: *const c_char,
    pub badge_locked_url: *const c_char,
}

#[repr(C)]
pub struct unl_user {
    pub username: *const c_char,
    pub display_name: *const c_char,
    pub token: *const c_char,
    pub avatar_url: *const c_char,
    pub score: u32,
    pub score_softcore: u32,
}

#[repr(C)]
pub struct unl_game {
    pub id: u32,
    pub title: *const c_char,
    pub icon_url: *const c_char,
}

#[repr(C)]
pub struct unl_callbacks {
    pub read_memory: extern "C" fn(*mut c_void, u32, *mut u8, u32) -> u32,
    pub request:
        extern "C" fn(*mut c_void, *const c_char, *const c_char, *const c_char, *mut c_void),
    pub event: extern "C" fn(*mut c_void, c_int, *const unl_achievement, *const c_char),
    pub done: extern "C" fn(*mut c_void, c_int, c_int, *const c_char),
}

unsafe extern "C" {
    pub fn unl_client_new(
        host: *const c_char,
        callbacks: *const unl_callbacks,
        ud: *mut c_void,
    ) -> *mut unl_client;
    pub fn unl_client_free(client: *mut unl_client);
    pub fn unl_client_login(client: *mut unl_client, username: *const c_char, token: *const c_char);
    pub fn unl_client_load(client: *mut unl_client, hash: *const c_char, console_id: u32);
    pub fn unl_client_reply(
        reply: *mut c_void,
        status: c_int,
        body: *const c_char,
        length: usize,
    ) -> c_int;
    pub fn unl_client_frame(client: *mut unl_client);
    pub fn unl_client_idle(client: *mut unl_client);
    pub fn unl_client_reset(client: *mut unl_client);
    pub fn unl_client_hardcore(client: *const unl_client) -> c_int;
    pub fn unl_client_game(client: *const unl_client, game: *mut unl_game) -> c_int;
    pub fn unl_client_summary(
        client: *const unl_client,
        total: *mut u32,
        unlocked: *mut u32,
        unsupported: *mut u32,
    );

    pub fn unl_user_agent(buffer: *mut c_char, size: usize) -> usize;
    pub fn unl_first_notice_id() -> u32;

    pub fn unl_request_login(
        host: *const c_char,
        username: *const c_char,
        password: *const c_char,
        token: *const c_char,
    ) -> *mut unl_request;
    pub fn unl_request_resolve_hash(host: *const c_char, hash: *const c_char) -> *mut unl_request;
    pub fn unl_request_game_sets(
        host: *const c_char,
        username: *const c_char,
        token: *const c_char,
        game_id: u32,
    ) -> *mut unl_request;
    pub fn unl_request_unlocks(
        host: *const c_char,
        username: *const c_char,
        token: *const c_char,
        game_id: u32,
    ) -> *mut unl_request;
    pub fn unl_request_url(request: *const unl_request) -> *const c_char;
    pub fn unl_request_body(request: *const unl_request) -> *const c_char;
    pub fn unl_request_content_type(request: *const unl_request) -> *const c_char;
    pub fn unl_request_free(request: *mut unl_request);

    pub fn unl_parse_login(
        status: c_int,
        body: *const c_char,
        length: usize,
        ud: *mut c_void,
        on_user: extern "C" fn(*mut c_void, *const unl_user),
        error: *mut c_char,
        error_size: usize,
    ) -> c_int;
    pub fn unl_parse_resolve_hash(
        status: c_int,
        body: *const c_char,
        length: usize,
        game_id: *mut u32,
        error: *mut c_char,
        error_size: usize,
    ) -> c_int;
    pub fn unl_parse_game_sets(
        status: c_int,
        body: *const c_char,
        length: usize,
        ud: *mut c_void,
        on_game: extern "C" fn(*mut c_void, *const unl_game),
        on_achievement: extern "C" fn(*mut c_void, *const unl_achievement),
        error: *mut c_char,
        error_size: usize,
    ) -> c_int;
    pub fn unl_parse_unlocks(
        status: c_int,
        body: *const c_char,
        length: usize,
        ud: *mut c_void,
        on_id: extern "C" fn(*mut c_void, u32),
        error: *mut c_char,
        error_size: usize,
    ) -> c_int;

    pub fn unl_hash_file(
        console_id: u32,
        path: *const c_char,
        hash: *mut c_char,
        error: *mut c_char,
        error_size: usize,
    ) -> c_int;
    pub fn unl_guess_console(path: *const c_char) -> u32;
}
