import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import kr.toxicity.command.BetterCommandSource;
import kr.toxicity.command.SenderType;
import kr.toxicity.hud.api.placeholder.HudPlaceholder;
import kr.toxicity.hud.api.plugin.ReloadInfo;
import kr.toxicity.hud.api.volatilecode.VolatileCodeHandler;
import kr.toxicity.hud.api.version.MinecraftVersion;
import net.kyori.adventure.audience.Audience;
import online.libang.glyph.GlyphImpl;
import online.libang.glyph.api.GlyphAPI;
import online.libang.glyph.api.GlyphBootstrap;
import online.libang.glyph.api.GlyphLogger;
import online.libang.glyph.hud.HudImpl;
import online.libang.glyph.manager.HudManagerImpl;
import online.libang.glyph.manager.ImageManager;
import online.libang.glyph.manager.LayoutManager;
import online.libang.glyph.manager.ListenerManagerImpl;
import online.libang.glyph.manager.PlaceholderManagerImpl;
import online.libang.glyph.manager.TextManagerImpl;
import online.libang.glyph.resource.GlobalResource;
import online.libang.glyph.util.YamlsKt;

/** Loads a Studio bundle using Glyph's image, font, layout and HUD parsers, without a game server. */
public final class VerifyGlyphExport {
    private static <T> T proxy(Class<T> type, InvocationHandler handler) {
        return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, handler));
    }

    public static void main(String[] args) throws Exception {
        Path bundle = Path.of(args[0]);
        Path jar = Path.of(args[1]).toAbsolutePath();
        Path data = Path.of(args[2]);
        Files.createDirectories(data);
        List<String> warnings = new ArrayList<>();
        GlyphLogger logger = proxy(GlyphLogger.class, (object, method, parameters) -> {
            if (method.getName().equals("warn")) {
                synchronized (warnings) {
                    warnings.addAll(List.of((String[]) parameters[0]));
                }
            }
            return null;
        });
        BetterCommandSource sender = proxy(BetterCommandSource.class, (object, method, parameters) -> switch (method.getName()) {
            case "type" -> SenderType.CONSOLE;
            case "audience" -> Audience.empty();
            case "name" -> "studio-export-probe";
            case "locale" -> Locale.US;
            case "hasPermission" -> true;
            default -> null;
        });
        VolatileCodeHandler volatileCode = proxy(VolatileCodeHandler.class, (object, method, parameters) -> null);
        GlyphBootstrap bootstrap = proxy(GlyphBootstrap.class, (object, method, parameters) -> switch (method.getName()) {
            case "dataFolder" -> data.toFile();
            case "jarFile" -> jar.toFile();
            case "core" -> GlyphAPI.inst();
            case "isVelocity" -> true;
            case "minecraftVersion" -> MinecraftVersion.V26_3;
            case "logger" -> logger;
            case "volatileCode" -> volatileCode;
            case "console" -> Audience.empty();
            case "consoleSource" -> sender;
            case "resource" -> VerifyGlyphExport.class.getClassLoader().getResourceAsStream((String) parameters[0]);
            default -> null;
        });
        GlyphAPI.inst(new GlyphImpl(bootstrap));

        // The renderer's dependencies are supplied by the live Paper platform and PAPI.
        // Stub their values so Glyph itself parses all listener and text expressions.
        var placeholders = PlaceholderManagerImpl.INSTANCE;
        placeholders.getNumberContainer().addPlaceholder("health", HudPlaceholder.of((arguments, event) -> player -> 80));
        placeholders.getNumberContainer().addPlaceholder("max_health", HudPlaceholder.of((arguments, event) -> player -> 100));
        placeholders.getStringContainer().addPlaceholder("papi",
            HudPlaceholder.<String>builder().requiredArgsLength(1).function((arguments, event) -> player -> switch (arguments.getFirst()) {
                case "tunacan_stamina_ratio" -> "0.65";
                case "tunacan_stamina_max" -> "100";
                default -> "65";
            }).build());
        ListenerManagerImpl.INSTANCE.addListener("health", configuration -> event -> player -> 0.8);

        var info = new ReloadInfo(sender, Set.of());
        var resources = new GlobalResource(info);
        ImageManager.INSTANCE.reload(bundle.toFile(), info, resources);
        TextManagerImpl.INSTANCE.start();
        TextManagerImpl.INSTANCE.reload(bundle.toFile(), info, resources);
        LayoutManager.INSTANCE.reload(bundle.toFile(), info, resources);
        HudManagerImpl.INSTANCE.reload(bundle.toFile(), info, resources);

        var imageYaml = YamlsKt.toYaml(bundle.resolve("images/dongwon_hud.yml").toFile());
        for (var entry : imageYaml) {
            if (ImageManager.INSTANCE.getImage(entry.getKey()) == null) {
                throw new AssertionError("Image parser rejected " + entry.getKey() + ": " + warnings);
            }
        }
        var layoutYaml = YamlsKt.toYaml(bundle.resolve("layouts/dongwon_hud.yml").toFile());
        for (var entry : layoutYaml) {
            var layout = LayoutManager.INSTANCE.getLayout(entry.getKey());
            if (layout == null || layout.getImage().size() != entry.getValue().asObject().get("images").asObject().get().size()
                || layout.getText().size() != entry.getValue().asObject().get("texts").asObject().get().size()) {
                throw new AssertionError("Layout parser omitted children: " + entry.getKey() + " " + warnings);
            }
        }
        if (HudManagerImpl.INSTANCE.getHud("dongwon_hud") == null) {
            var yaml = YamlsKt.toYaml(bundle.resolve("huds/dongwon_hud.yml").toFile());
            new HudImpl("dongwon_hud", resources, yaml.get("dongwon_hud").asObject());
            throw new AssertionError("HUD manager did not retain the sample: " + warnings);
        }
        System.out.println("Glyph loaded the exported HUD, its layout, its bitmap font, and every image and listener definition.");
    }
}
