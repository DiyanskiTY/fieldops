package com.palovtech.fieldops.ui.complete

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import androidx.compose.ui.geometry.Offset
import androidx.core.graphics.createBitmap
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.ByteArrayOutputStream
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The customer's signature, as strokes of points in the pad's pixels. A tap alone is not a
 * signature: it is empty until some stroke has moved.
 */
class SignatureState {
    private val mutableStrokes = MutableStateFlow<List<List<Offset>>>(emptyList())

    val strokes: StateFlow<List<List<Offset>>> = mutableStrokes.asStateFlow()

    val isEmpty: Boolean get() = isBlank(mutableStrokes.value)

    fun begin(at: Offset) = mutableStrokes.update { it + listOf(listOf(at)) }

    fun extend(to: Offset) =
        mutableStrokes.update { strokes ->
            if (strokes.isEmpty()) listOf(listOf(to)) else strokes.dropLast(1) + listOf(strokes.last() + to)
        }

    fun clear() {
        mutableStrokes.value = emptyList()
    }
}

/** True while [strokes] hold no line (nothing, or taps only). */
fun isBlank(strokes: List<List<Offset>>): Boolean = strokes.none { it.size > 1 }

/** The signature as the PNG the API takes: black on white, cropped to the strokes, at most [maxWidth] wide. */
object SignaturePng {
    fun render(
        strokes: List<List<Offset>>,
        strokeWidth: Float = 5f,
        padding: Int = 16,
        maxWidth: Int = 800,
    ): ByteArray {
        val lines = strokes.filter { it.size > 1 }
        require(lines.isNotEmpty()) { "An empty signature cannot be drawn" }
        val points = lines.flatten()
        val left = points.minOf { it.x }
        val top = points.minOf { it.y }
        val contentWidth = points.maxOf { it.x } - left
        val contentHeight = points.maxOf { it.y } - top
        val scale = if (contentWidth > 0f) min(1f, (maxWidth - 2 * padding) / contentWidth) else 1f

        val bitmap =
            createBitmap(
                (contentWidth * scale).roundToInt() + 2 * padding,
                (contentHeight * scale).roundToInt() + 2 * padding,
            )
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.WHITE)
        val ink =
            Paint().apply {
                color = Color.BLACK
                style = Paint.Style.STROKE
                this.strokeWidth = maxOf(2f, strokeWidth * scale)
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
                isAntiAlias = true
            }

        fun x(point: Offset) = (point.x - left) * scale + padding

        fun y(point: Offset) = (point.y - top) * scale + padding
        lines.forEach { line ->
            val path = Path()
            path.moveTo(x(line.first()), y(line.first()))
            line.drop(1).forEach { path.lineTo(x(it), y(it)) }
            canvas.drawPath(path, ink)
        }
        return ByteArrayOutputStream().use { out ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            bitmap.recycle()
            out.toByteArray()
        }
    }
}
