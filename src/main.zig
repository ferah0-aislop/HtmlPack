//! Packs a static site directory (e.g. an mdBook `book/`) into one HTML file.
//! Every file is embedded; src/runtime.js serves them back to the pages at runtime.
//! Usage: htmlpack <site-dir> <out.html>
const std = @import("std");
const Io = std.Io;
const Allocator = std.mem.Allocator;

/// First bytes of every packed file, so re-packing a dir that contains an old output skips it.
const marker = "<!DOCTYPE html><!-- htmlpack -->";
const max_file = 512 * 1024 * 1024;

pub fn main(init: std.process.Init) !void {
    const a = init.arena.allocator();
    const io = init.io;
    const args = try init.minimal.args.toSlice(a);
    if (args.len != 3) {
        try Io.File.stderr().writeStreamingAll(io, "usage: htmlpack <site-dir> <out.html>\n");
        std.process.exit(2);
    }
    var site = try Io.Dir.cwd().openDir(io, args[1], .{ .iterate = true });
    defer site.close(io);

    var out: std.Io.Writer.Allocating = .init(a);
    try pack(a, io, site, &out.writer);
    try Io.Dir.cwd().writeFile(io, .{ .sub_path = args[2], .data = out.written() });
}

fn pack(a: Allocator, io: Io, site: Io.Dir, w: *Io.Writer) !void {
    try w.writeAll(marker ++ "\n<html><head><meta charset=\"UTF-8\">" ++
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title></title>" ++
        "<style>html,body{margin:0;height:100%;overflow:hidden}#page{display:block;border:0;width:100%;height:100%}</style>" ++
        "</head><body><iframe id=\"page\" title=\"page\"></iframe>\n<script>const F={\n");

    var walker = try site.walk(a);
    defer walker.deinit();
    while (try walker.next(io)) |e| {
        if (e.kind != .file) continue;
        const data = try e.dir.readFileAlloc(io, e.basename, a, .limited(max_file));
        defer a.free(data);
        if (std.mem.startsWith(u8, data, marker)) continue;
        try w.print("{f}:\"", .{std.json.fmt(e.path, .{})});
        try std.base64.standard.Encoder.encodeWriter(w, data);
        try w.writeAll("\",\n");
    }

    try w.writeAll("};</script>\n<script>\n" ++ @embedFile("runtime.js") ++ "</script></body></html>\n");
}

test "pack embeds files and skips previous outputs" {
    const io = std.testing.io;
    var tmp = std.testing.tmpDir(.{ .iterate = true });
    defer tmp.cleanup();
    try tmp.dir.createDirPath(io, "sub");
    try tmp.dir.writeFile(io, .{ .sub_path = "sub/a.html", .data = "hi" });
    try tmp.dir.writeFile(io, .{ .sub_path = "old.html", .data = marker ++ "x" });

    var arena: std.heap.ArenaAllocator = .init(std.testing.allocator);
    defer arena.deinit();
    var out: std.Io.Writer.Allocating = .init(arena.allocator());
    try pack(arena.allocator(), io, tmp.dir, &out.writer);
    const s = out.written();
    try std.testing.expect(std.mem.indexOf(u8, s, "\"sub/a.html\":\"aGk=\"") != null);
    try std.testing.expect(std.mem.indexOf(u8, s, "old.html") == null);
}
