package com.palovtech.fieldops.ui.complete

import android.graphics.BitmapFactory
import android.graphics.Color
import androidx.compose.ui.geometry.Offset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SignatureStateTest {
    private fun SignatureState.line(
        from: Offset,
        to: Offset,
    ) {
        begin(from)
        extend(Offset((from.x + to.x) / 2, (from.y + to.y) / 2))
        extend(to)
    }

    @Test
    fun `a new pad is empty, a tap is not a signature, a line is`() {
        val pad = SignatureState()
        assertTrue(pad.isEmpty)
        pad.begin(Offset(10f, 10f))
        assertTrue(pad.isEmpty)
        pad.extend(Offset(40f, 20f))
        assertFalse(pad.isEmpty)
    }

    @Test
    fun `strokes keep their points in order`() {
        val pad = SignatureState()
        pad.line(Offset(0f, 0f), Offset(10f, 10f))
        pad.begin(Offset(50f, 50f))
        pad.extend(Offset(60f, 40f))
        assertEquals(
            listOf(
                listOf(Offset(0f, 0f), Offset(5f, 5f), Offset(10f, 10f)),
                listOf(Offset(50f, 50f), Offset(60f, 40f)),
            ),
            pad.strokes.value,
        )
    }

    @Test
    fun `clear starts over`() {
        val pad = SignatureState()
        pad.line(Offset(0f, 0f), Offset(10f, 10f))
        pad.clear()
        assertTrue(pad.isEmpty)
        assertEquals(emptyList<List<Offset>>(), pad.strokes.value)
    }

    @Test
    fun `the PNG is the strokes in black on white, cropped with a margin`() {
        val pad = SignatureState()
        pad.line(Offset(100f, 200f), Offset(300f, 200f))
        pad.line(Offset(200f, 150f), Offset(200f, 250f))

        val png = SignaturePng.render(pad.strokes.value, strokeWidth = 6f, padding = 16)
        val image = checkNotNull(BitmapFactory.decodeByteArray(png, 0, png.size))
        assertEquals(200 + 2 * 16, image.width)
        assertEquals(100 + 2 * 16, image.height)
        assertEquals("a corner is paper", Color.WHITE, image.getPixel(0, 0))
        assertEquals("the middle is ink", Color.BLACK, image.getPixel(16 + 100, 16 + 50))
        assertTrue(png.size < 1_000_000)
    }

    @Test
    fun `a wide signature is scaled down to fit`() {
        val pad = SignatureState()
        pad.line(Offset(0f, 0f), Offset(3000f, 300f))

        val image =
            SignaturePng
                .render(
                    pad.strokes.value,
                    maxWidth = 800,
                ).let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        assertEquals(800, image.width)
        assertTrue(image.height < 120)
    }
}
