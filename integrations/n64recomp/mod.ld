/* Where the runtime expects mods before it moves them. The sections keep the names that
 * N64Recomp's mod tool looks for. */
MEMORY { mods (ARWX) : ORIGIN = 0x81000000, LENGTH = 64M }
SECTIONS { /DISCARD/ : { *(.got) *(.MIPS.abiflags) *(.reginfo) *(.pdr) *(.comment) } }
