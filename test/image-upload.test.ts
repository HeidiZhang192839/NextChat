import { cacheImageToBase64Image, uploadImage } from "../app/utils/chat";

jest.mock("heic2any", () => jest.fn());
jest.mock("@/app/locales", () => ({ Error: { Unauthorized: "Unauthorized" } }));
jest.mock("../app/utils/cloud/gdrive", () => ({
  isMobileDevice: jest.fn(),
}));
import { isMobileDevice } from "../app/utils/cloud/gdrive";

const heic2any = require("heic2any") as jest.Mock;

describe("image upload image handling", () => {
  let canvasToDataUrl: jest.SpyInstance;
  let canvasGetContext: jest.SpyInstance;
  const mobileMock = isMobileDevice as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mobileMock.mockReturnValue(false);
    canvasToDataUrl = jest
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockReturnValue("data:image/jpeg;base64,compressed");
    canvasGetContext = jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({
        clearRect: jest.fn(),
        drawImage: jest.fn(),
      } as any);
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      set() {
        Object.defineProperty(this, "width", { configurable: true, value: 1 });
        Object.defineProperty(this, "height", { configurable: true, value: 1 });
        queueMicrotask(() => this.onload?.(new Event("load")));
      },
    });
  });

  afterEach(() => {
    mobileMock.mockReset();
    canvasToDataUrl.mockRestore();
    canvasGetContext.mockRestore();
  });

  test("desktop cache reads the original image data URL", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      blob: () => Promise.resolve(new Blob(["png"], { type: "image/png" })),
    }) as jest.Mock;

    await expect(
      cacheImageToBase64Image("/api/cache/desktop-image"),
    ).resolves.toMatch(/^data:image\/png;base64,/);
    expect(canvasToDataUrl).not.toHaveBeenCalled();
  });

  test("desktop upload reads the original image data URL when service worker is off", async () => {
    window._SW_ENABLED = false;
    await expect(
      uploadImage(new Blob(["png"], { type: "image/png" })),
    ).resolves.toMatch(/^data:image\/png;base64,/);
    expect(canvasToDataUrl).not.toHaveBeenCalled();
  });

  test("desktop HEIC upload converts to JPEG without canvas compression", async () => {
    heic2any.mockResolvedValue(new Blob(["jpeg"], { type: "image/jpeg" }));
    const result = await uploadImage(
      new Blob(["heic"], { type: "image/HEIF" }),
    );
    expect(result).toMatch(/^data:image\/jpeg;base64,/);
    expect(heic2any).toHaveBeenCalledWith({
      blob: expect.any(Blob),
      toType: "image/jpeg",
    });
    expect(canvasToDataUrl).not.toHaveBeenCalled();
  });

  test("mobile cache and upload retain compression", async () => {
    mobileMock.mockReturnValue(true);
    global.fetch = jest.fn().mockResolvedValue({
      blob: () => Promise.resolve(new Blob(["png"], { type: "image/png" })),
    }) as jest.Mock;
    window._SW_ENABLED = false;

    await cacheImageToBase64Image("/api/cache/mobile-image");
    await uploadImage(new Blob(["png"], { type: "image/png" }));

    expect(canvasToDataUrl).toHaveBeenCalledTimes(2);
  });
});
