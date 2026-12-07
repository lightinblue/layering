package expo.modules.plannerocr

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android stub — 포개 MVP is iOS-only. OCR unavailable here.
 */
class PlannerOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PlannerOcr")

    Function("isAvailable") {
      false
    }

    AsyncFunction("recognizeText") { _: String ->
      mapOf(
        "text" to "",
        "blocks" to emptyList<Map<String, Any>>()
      )
    }
  }
}
