import { ImageGenerator } from "@/src/components/image-generator/image-generator";

/**
 * Pages context panel extension: generate alternative images for the page being edited.
 * Register this route as the "Page context panel" extension point in App Studio.
 */
export default function PagesImageGeneratorPage() {
  return <ImageGenerator />;
}
