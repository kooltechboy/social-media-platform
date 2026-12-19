import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tukubi_mobile/features/posts/data/draft_store.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{});
  });

  test('saves, updates, reloads, and deletes offline drafts', () async {
    final store = DraftStore();
    expect(await store.loadDrafts(), isEmpty);

    final created = await store.saveDraft(
      content: 'Sunrise over Bridgetown',
      visibility: 'public',
    );
    var drafts = await store.loadDrafts();
    expect(drafts.length, 1);
    expect(drafts.first.content, 'Sunrise over Bridgetown');

    await store.saveDraft(
      id: created.id,
      content: 'Sunrise over Bridgetown (edited)',
      visibility: 'followers',
    );
    drafts = await store.loadDrafts();
    expect(drafts.length, 1);
    expect(drafts.first.content, 'Sunrise over Bridgetown (edited)');
    expect(drafts.first.visibility, 'followers');

    await store.deleteDraft(created.id);
    expect(await store.loadDrafts(), isEmpty);
  });
}
