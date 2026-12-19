import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

class ComposerDraft {
  const ComposerDraft({
    required this.id,
    required this.content,
    required this.visibility,
    required this.updatedAt,
  });

  final String id;
  final String content;
  final String visibility;
  final DateTime updatedAt;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'content': content,
    'visibility': visibility,
    'updatedAt': updatedAt.toUtc().toIso8601String(),
  };

  factory ComposerDraft.fromJson(Map<String, dynamic> json) {
    return ComposerDraft(
      id: (json['id'] as String?) ?? const Uuid().v4(),
      content: (json['content'] as String?) ?? '',
      visibility: (json['visibility'] as String?) ?? 'public',
      updatedAt:
          DateTime.tryParse((json['updatedAt'] as String?) ?? '') ??
          DateTime.now().toUtc(),
    );
  }
}

/// Offline-safe local draft persistence so users never lose posts when
/// Caribbean mobile connectivity drops.
class DraftStore {
  static const String _key = 'tukubi_mobile_composer_drafts_v1';
  static const Uuid _uuid = Uuid();

  Future<List<ComposerDraft>> loadDrafts() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null || raw.isEmpty) return const <ComposerDraft>[];
    final decoded = jsonDecode(raw);
    if (decoded is! List) return const <ComposerDraft>[];
    return decoded
        .whereType<Map<String, dynamic>>()
        .map(ComposerDraft.fromJson)
        .toList()
      ..sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
  }

  Future<ComposerDraft> saveDraft({
    String? id,
    required String content,
    required String visibility,
  }) async {
    final drafts = List<ComposerDraft>.from(await loadDrafts());
    final draft = ComposerDraft(
      id: id ?? _uuid.v4(),
      content: content,
      visibility: visibility,
      updatedAt: DateTime.now().toUtc(),
    );
    drafts.removeWhere((d) => d.id == draft.id);
    drafts.insert(0, draft);
    await _persist(drafts);
    return draft;
  }

  Future<void> deleteDraft(String id) async {
    final drafts = List<ComposerDraft>.from(await loadDrafts());
    drafts.removeWhere((d) => d.id == id);
    await _persist(drafts);
  }

  Future<void> _persist(List<ComposerDraft> drafts) async {
    final prefs = await SharedPreferences.getInstance();
    final trimmed = drafts.take(25).map((d) => d.toJson()).toList();
    await prefs.setString(_key, jsonEncode(trimmed));
  }
}
