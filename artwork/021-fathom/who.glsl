#pragma once
// Which fish and bubbles a ray from the eye might meet: one bit each, by direction.
// Four tiles of 64 x 64 directions, 11 bits to a channel, which a half float still
// holds exactly. Fish fill channels 0..8 and bubbles 9..14.

const int WHO_N = 64, WHO_BITS = 11, WHO_BUBBLE = 9;

/** The next one in the mask, lowest first, taken out of it. */
int whoNext(inout uint mask) {
    uint bit = mask & (~mask + 1u);
    mask ^= bit;
    return int(log2(float(bit)) + 0.5);
}
